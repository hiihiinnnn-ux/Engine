import { Pool } from "undici";
import { z } from "zod";
import {
  DOLLAR,
  money,
  utcWindows,
  type Config,
} from "../../configuration/src/index";
import { ApiError } from "../../contracts/src/index";

export type ProviderPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };
export type Message =
  | { role: "user" | "assistant"; content: string | ProviderPart[] }
  | { role: "system"; content: string };
export const imagePromptTokenBound = 1_000_000;
const imageProvider = "alibaba";
export type Usage = { inputTokens: number; outputTokens: number; cost: bigint };
export type MeasuredUsage = Omit<Usage, "cost"> & { cost?: bigint };
export type ProviderEvent = {
  generation?: string;
  content?: string;
  finish?: string;
  usage?: MeasuredUsage;
  done?: boolean;
};
export interface Provider {
  ready(): boolean;
  complete(
    messages: Message[],
    maxTokens: number,
    stream: boolean,
    signal: AbortSignal,
    reservation: bigint,
  ): AsyncGenerator<ProviderEvent>;
  reconcile(generation: string, signal: AbortSignal): Promise<Usage | null>;
  close(): Promise<void>;
}

const tokenCount = z.number().int().min(0).max(2_000_000);
const usageSchema = z.object({
  prompt_tokens: tokenCount,
  completion_tokens: tokenCount,
  cost: z.union([z.number(), z.string()]).nullish(),
});
const text = z.object({ content: z.string().nullish() });
const packetSchema = z.object({
  id: z.string().min(1).max(150).optional(),
  choices: z
    .array(
      z.object({
        delta: text.optional(),
        message: text.optional(),
        finish_reason: z.string().nullish(),
      }),
    )
    .optional(),
  usage: z.unknown().optional(),
  error: z.unknown().optional(),
});
const generationSchema = z.object({
  data: z.object({
    total_cost: z.union([z.number(), z.string()]),
    tokens_prompt: tokenCount,
    tokens_completion: tokenCount,
  }),
});

function providerCost(value: string | number) {
  const cost = money(value);
  if (cost > 9_000_000n * DOLLAR) throw new Error("Out of range");
  return cost;
}

export function packet(input: unknown): ProviderEvent {
  const parsed = packetSchema.safeParse(input);
  if (!parsed.success || parsed.data.error)
    throw new ApiError(502, "PROVIDER_ERROR");
  const { id, choices, usage } = parsed.data;
  const choice = choices?.[0];
  const counts = usageSchema.safeParse(usage);
  return {
    generation: id,
    content: choice?.delta?.content ?? choice?.message?.content ?? undefined,
    finish: choice?.finish_reason ?? undefined,
    usage: counts.success
      ? {
          inputTokens: counts.data.prompt_tokens,
          outputTokens: counts.data.completion_tokens,
          cost:
            counts.data.cost == null
              ? undefined
              : providerCost(counts.data.cost),
        }
      : undefined,
  };
}

export async function* sse(
  chunks: AsyncIterable<Uint8Array | string>,
): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let pending = "";
  let lines: string[] = [];
  let eventLength = 0;
  for await (const chunk of chunks) {
    pending +=
      typeof chunk === "string"
        ? chunk
        : decoder.decode(chunk, { stream: true });
    let newline = pending.indexOf("\n");
    while (newline >= 0) {
      const line = pending.slice(0, newline).replace(/\r$/, "");
      pending = pending.slice(newline + 1);
      if (line === "" && lines.length) {
        yield lines.join("\n");
        lines = [];
        eventLength = 0;
      } else if (line.startsWith("data:")) {
        eventLength += line.length;
        if (eventLength > 1_048_576) throw new ApiError(502, "PROVIDER_ERROR");
        lines.push(line.slice(5).replace(/^ /, ""));
      }
      newline = pending.indexOf("\n");
    }
    if (pending.length > 1_048_576) throw new ApiError(502, "PROVIDER_ERROR");
  }
}

export class KnownProviderRejection extends ApiError {
  constructor(status = 502, code = "PROVIDER_ERROR", retryAfter?: number) {
    super(status, code, retryAfter);
  }
}

const keyBudget = z.object({
  data: z.object({
    limit: z.number().positive(),
    limit_remaining: z.number(),
    limit_reset: z.literal("monthly"),
    is_management_key: z.literal(false).optional(),
    is_provisioning_key: z.literal(false).optional(),
    include_byok_in_limit: z.literal(true),
    byok_usage_monthly: z.literal(0),
  }),
});

export function verifyKeyBudget(
  details: unknown,
  reservation: bigint,
  now = new Date(),
) {
  const result = keyBudget.safeParse(details);
  if (!result.success || money(result.data.data.limit) > 8n * DOLLAR)
    throw new KnownProviderRejection(503, "SERVICE_UNAVAILABLE");
  const remaining = result.data.data.limit_remaining;
  if (remaining <= 0 || money(remaining) < reservation) {
    const retryAfter = Math.max(
      1,
      Math.ceil((+utcWindows(now).nextMonth - +now) / 1_000),
    );
    throw new KnownProviderRejection(
      429,
      "MONTHLY_BUDGET_EXCEEDED",
      retryAfter,
    );
  }
}

const endpointData = z.object({
  data: z.object({
    id: z.string(),
    architecture: z.object({
      input_modalities: z.array(z.string()),
      output_modalities: z.array(z.string()),
    }),
    endpoints: z.array(
      z.object({
        tag: z.string(),
        context_length: z.number().int().positive(),
        supported_parameters: z.array(z.string()),
        pricing: z.record(z.string(), z.unknown()),
      }),
    ),
  }),
});

export function verifyImageEndpoint(input: unknown, config: Config) {
  const result = endpointData.safeParse(input);
  if (
    !result.success ||
    result.data.data.id !== config.AI_MODEL ||
    !result.data.data.architecture.input_modalities.includes("image") ||
    result.data.data.architecture.output_modalities.join() !== "text"
  )
    throw new KnownProviderRejection(503, "MODALITY_UNAVAILABLE");
  const endpoints = result.data.data.endpoints.filter(
    (endpoint) => endpoint.tag === imageProvider,
  );
  try {
    if (endpoints.length !== 1) throw new Error("Unverified endpoint");
    const { context_length, pricing, supported_parameters } = endpoints[0];
    if (
      context_length > imagePromptTokenBound ||
      !supported_parameters.includes("max_tokens") ||
      !supported_parameters.includes("reasoning") ||
      money(pricing.prompt) > config.PROMPT_PRICE_CEILING_USD ||
      money(pricing.completion) > config.OUTPUT_PRICE_CEILING_USD ||
      Object.entries(pricing).some(
        ([field, value]) =>
          !["prompt", "completion", "discount"].includes(field) &&
          money(value) !== 0n,
      )
    )
      throw new Error("Unverified prices");
  } catch {
    throw new KnownProviderRejection(503, "MODALITY_UNAVAILABLE");
  }
}

export function openRouter(config: Config): Provider {
  const pool = new Pool("https://openrouter.ai", {
    connections: config.MAX_CONCURRENT_REQUESTS,
    keepAliveTimeout: 15_000,
    keepAliveMaxTimeout: 60_000,
    headersTimeout: config.PROVIDER_TIMEOUT_MS,
    bodyTimeout: config.PROVIDER_TIMEOUT_MS,
  });
  const apiKey = config.OPENROUTER_API_KEY;
  const headers = {
    authorization: "Bearer " + apiKey,
    "content-type": "application/json",
  };
  const enabled = Boolean(apiKey && config.OPENROUTER_ALLOW_BILLABLE_INFERENCE);
  return {
    ready: () => enabled,
    async *complete(messages, maxTokens, stream, signal, reservation) {
      if (!enabled)
        throw new KnownProviderRejection(503, "SERVICE_UNAVAILABLE");
      let details: unknown;
      try {
        const { body, statusCode } = await pool.request({
          path: "/api/v1/key",
          method: "GET",
          headers,
          signal: AbortSignal.any([signal, AbortSignal.timeout(4_000)]),
        });
        if (statusCode !== 200) body.destroy();
        else details = await body.json();
      } catch {
        // A failed metadata request never starts a generation.
        throw new KnownProviderRejection(503, "SERVICE_UNAVAILABLE");
      }
      verifyKeyBudget(details, reservation);
      const image = messages.some(
        (message) =>
          Array.isArray(message.content) &&
          message.content.some((part) => part.type === "image_url"),
      );
      if (image) {
        if (!config.ALSAF_VERIFIED_IMAGE_INPUT)
          throw new KnownProviderRejection(503, "MODALITY_UNAVAILABLE");
        try {
          const { body, statusCode } = await pool.request({
            path: "/api/v1/models/" + config.AI_MODEL + "/endpoints",
            method: "GET",
            signal: AbortSignal.any([signal, AbortSignal.timeout(4_000)]),
          });
          if (statusCode !== 200) {
            body.destroy();
            throw new Error("Endpoint metadata unavailable");
          }
          verifyImageEndpoint(JSON.parse(await body.text()), config);
        } catch {
          throw new KnownProviderRejection(503, "MODALITY_UNAVAILABLE");
        }
      }
      const { body, statusCode } = await pool.request({
        path: "/api/v1/chat/completions",
        method: "POST",
        headers,
        signal,
        body: JSON.stringify({
          model: config.AI_MODEL,
          messages,
          max_tokens: maxTokens,
          stream,
          usage: { include: true },
          reasoning: { enabled: false, exclude: true },
          provider: {
            ...(image && { only: [imageProvider] }),
            data_collection: "deny",
            zdr: config.OPENROUTER_ZDR,
            allow_fallbacks: false,
            require_parameters: true,
            max_price: {
              prompt: Number(config.PROMPT_PRICE_CEILING_USD) / 1_000_000,
              completion: Number(config.OUTPUT_PRICE_CEILING_USD) / 1_000_000,
              request: 0,
              ...(image && { image: 0 }),
            },
          },
        }),
      });
      if (statusCode !== 200) {
        body.destroy();
        if ([400, 401, 402, 403, 404, 413, 422, 429].includes(statusCode))
          throw new KnownProviderRejection();
        throw new ApiError(502, "PROVIDER_ERROR");
      }
      if (!stream) {
        yield packet(await body.json());
        yield { done: true };
        return;
      }
      try {
        for await (const event of sse(body)) {
          if (event.trim() === "[DONE]") {
            yield { done: true };
            return;
          }
          yield packet(JSON.parse(event));
        }
      } finally {
        if (!body.destroyed) body.destroy();
      }
    },
    async reconcile(generation, signal) {
      if (!apiKey) return null;
      const { body, statusCode } = await pool.request({
        path: "/api/v1/generation?" + new URLSearchParams({ id: generation }),
        method: "GET",
        headers,
        signal,
      });
      if (statusCode !== 200) {
        body.destroy();
        return null;
      }
      const result = generationSchema.safeParse(await body.json());
      if (!result.success) return null;
      const { total_cost, tokens_prompt, tokens_completion } = result.data.data;
      return {
        cost: providerCost(total_cost),
        inputTokens: tokens_prompt,
        outputTokens: tokens_completion,
      };
    },
    close: () => pool.close(),
  };
}
