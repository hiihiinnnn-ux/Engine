import { once } from "node:events";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  type Provider,
  type MeasuredUsage,
  KnownProviderRejection,
} from "../../../packages/ai-provider/src/index";
import { DOLLAR, type Config } from "../../../packages/configuration/src/index";
import { ApiError } from "../../../packages/contracts/src/index";
import { chatBodyLimit } from "../../../packages/contracts/src/service-limits";
import {
  admit,
  capabilities,
  enqueueSettlement,
  findKey,
  markDispatched,
  rememberGeneration,
  type KeyLookup,
} from "./ledger";
import type { KeyCache } from "./key-cache";
import { materialize } from "./settle";
import { FinalAnswer } from "./final-answer";

function usageResponse(usage: MeasuredUsage | undefined) {
  if (!usage) return null;
  const money =
    usage.cost === undefined
      ? null
      : (usage.cost / DOLLAR).toString() +
        "." +
        (usage.cost % DOLLAR).toString().padStart(12, "0");
  return {
    prompt_tokens: usage.inputTokens,
    completion_tokens: usage.outputTokens,
    total_tokens: usage.inputTokens + usage.outputTokens,
    cost_usd: money,
  };
}

export function gateway(
  app: FastifyInstance,
  config: Config,
  cache: KeyCache,
  provider: Provider,
  recover: () => Promise<void>,
) {
  const uploads = new WeakSet<FastifyRequest>();
  let activeUploads = 0;
  const endUpload = (request: FastifyRequest) => {
    if (uploads.delete(request)) activeUploads--;
  };
  app.get("/v1/capabilities", async (request) =>
    capabilities(
      await findKey(cache, config, request.headers.authorization),
      config,
      provider.ready(),
    ),
  );
  const lookups = new WeakMap<
    FastifyRequest,
    { key: KeyLookup; begin: number }
  >();
  app.post(
    "/v1/chat/completions",
    {
      bodyLimit: chatBodyLimit,
      onRequest: async (request, reply) => {
        if (
          request.headers["content-encoding"] &&
          request.headers["content-encoding"] !== "identity"
        )
          throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE");
        const length = request.headers["content-length"];
        if (length && Number(length) > chatBodyLimit)
          throw new ApiError(413, "PAYLOAD_TOO_LARGE");
        if (!length || Number(length) > 128 * 1024) {
          if (activeUploads >= 6)
            throw new ApiError(429, "MEDIA_CONCURRENCY_LIMIT_EXCEEDED", 1);
          uploads.add(request);
          activeUploads++;
          reply.raw.once("close", () => endUpload(request));
        }
        const begin = performance.now();
        lookups.set(request, {
          begin,
          key: await findKey(cache, config, request.headers.authorization),
        });
      },
    },
    async (request, reply) => {
      const lookup = lookups.get(request);
      if (!lookup) throw new ApiError(503, "SERVICE_UNAVAILABLE");
      const { key, begin } = lookup;
      const disconnect = new AbortController();
      const timed = AbortSignal.timeout(config.PROVIDER_TIMEOUT_MS);
      const signal = AbortSignal.any([timed, disconnect.signal]);
      const onClose = () => {
        if (!reply.raw.writableFinished) disconnect.abort();
      };
      reply.raw.once("close", onClose);
      await recover();
      const data = await admit(
        request.body,
        key,
        config,
        request.id,
        begin,
        provider.ready(),
        new Date(),
        signal,
      );
      await markDispatched(request.id, config.PROVIDER_TIMEOUT_MS);

      let generation: string | undefined;
      let usage: MeasuredUsage | undefined;
      let content = "";
      const finalAnswer = new FinalAnswer();
      let finish = "stop";
      let firstToken: number | undefined;
      let dispatchedAt = 0;
      let streaming = false;
      let done = false;
      const envelope = {
        id: request.id,
        model: config.AI_MODEL,
        created: Math.floor(Date.now() / 1_000),
      };
      const send = async (data: string | object) => {
        signal.throwIfAborted();
        if (!streaming) {
          reply.hijack();
          reply.raw.writeHead(200, {
            ...Object.fromEntries(
              Object.entries(reply.getHeaders()).filter(
                ([, value]) => value !== undefined,
              ),
            ),
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-store, no-transform",
            "x-accel-buffering": "no",
          });
          streaming = true;
        }
        const buffer =
          "data: " +
          (typeof data === "string" ? data : JSON.stringify(data)) +
          "\n\n";
        if (!reply.raw.write(buffer))
          await once(reply.raw, "drain", { signal });
      };

      const emitVisible = async (visible: string) => {
        if (visible) {
          firstToken ??= Math.round(performance.now() - begin);
          if (data.stream)
            await send({
              ...envelope,
              object: "chat.completion.chunk",
              choices: [
                {
                  index: 0,
                  delta: { content: visible },
                  finish_reason: null,
                },
              ],
            });
          else content += visible;
        }
      };

      try {
        dispatchedAt = performance.now();
        for await (const event of provider.complete(
          data.messages,
          data.maxTokens,
          data.stream,
          signal,
          data.estimate,
        )) {
          if (event.generation && !generation) {
            generation = event.generation;
            // Store the upstream ID even if the client disconnects before usage is reported.
            await rememberGeneration(request.id, generation);
          }
          if (event.usage) usage = event.usage;
          if (event.finish) finish = event.finish;
          if (event.content)
            await emitVisible(finalAnswer.write(event.content));
          if (event.done) done = true;
        }
        if (!done) throw new ApiError(502, "PROVIDER_ERROR");
        await emitVisible(finalAnswer.finish());
        await enqueueSettlement(request.id, {
          ...usage,
          outcome: "SUCCESS",
          firstTokenMs: firstToken,
          latencyMs: Math.round(performance.now() - begin),
        });
        if (data.stream) {
          await send({
            ...envelope,
            object: "chat.completion.chunk",
            choices: [{ index: 0, delta: {}, finish_reason: finish }],
            usage: usageResponse(usage),
          });
          await send("[DONE]");
          reply.raw.end();
          return;
        }
        return {
          ...envelope,
          object: "chat.completion",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content },
              finish_reason: finish,
            },
          ],
          usage: usageResponse(usage),
        };
      } catch (error) {
        const failure = disconnect.signal.aborted
          ? new ApiError(499, "CLIENT_DISCONNECTED")
          : timed.aborted
            ? new ApiError(504, "PROVIDER_TIMEOUT")
            : error instanceof ApiError
              ? error
              : new ApiError(502, "PROVIDER_ERROR");
        await enqueueSettlement(request.id, {
          ...usage,
          cost:
            usage?.cost ??
            (error instanceof KnownProviderRejection ? 0n : undefined),
          outcome: failure.code,
          firstTokenMs: firstToken,
          latencyMs: Math.round(performance.now() - begin),
        }).catch(() =>
          request.log.error({ event: "usage_outbox_update_failed" }),
        );
        if (streaming) {
          if (!reply.raw.destroyed && !reply.raw.writableEnded) {
            reply.raw.end(
              "data: " +
                JSON.stringify({
                  error: { code: failure.code, request_id: request.id },
                }) +
                "\n\n",
            );
          }
          return;
        }
        if (disconnect.signal.aborted) {
          reply.hijack();
          return;
        }
        throw failure;
      } finally {
        reply.raw.off("close", onClose);
        await materialize(request.id).catch(() => {
          request.log.error({ event: "usage_settlement_deferred" });
        });
        request.log.info({
          event: "inference_completed",
          elapsed_ms: Math.round(performance.now() - begin),
          gateway_pre_provider_ms: Math.round(dispatchedAt - begin),
          first_token_ms: firstToken,
        });
      }
    },
  );
}
