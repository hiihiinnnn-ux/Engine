import { randomUUID } from "node:crypto";
import Fastify, { LogController } from "fastify";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import cors from "@fastify/cors";
import { Prisma } from "@prisma/client";
import {
  openRouter,
  type Provider,
} from "../../../packages/ai-provider/src/index";
import { ApiError } from "../../../packages/contracts/src/index";
import type { Config } from "../../../packages/configuration/src/index";
import { db } from "../../../packages/database/src/index";
import { authRoutes, browserGuard } from "./auth";
import { controlRoutes } from "./control";
import { gateway } from "./gateway";
import { createRedis } from "./redis";
import { openApi } from "./openapi";

export async function createServer(
  config: Config,
  dependencies: { provider?: Provider; loadApps?: () => Promise<unknown> } = {},
) {
  const app = Fastify({
    logger:
      config.NODE_ENV === "test"
        ? false
        : {
            redact: {
              paths: [
                "req.headers",
                "res.headers",
                "body",
                "password",
                "key",
                "authorization",
              ],
              remove: true,
            },
          },
    logController: new LogController({ disableRequestLogging: true }),
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    bodyLimit: 128 * 1024,
    requestTimeout: 15_000,
    trustProxy: (_address, hop) => hop < config.TRUST_PROXY_HOPS,
  });
  const cache = createRedis(config.REDIS_URL);
  cache.on("error", () => app.log.warn({ event: "redis_connection_error" }));
  const provider = dependencies.provider ?? openRouter(config);
  await cache.connect().catch(() => undefined);
  app.addHook("onClose", async () => {
    cache.disconnect();
    await provider.close();
  });
  await app.register(cookie);
  await app.register(helmet);
  await app.register(cors, {
    origin: (origin, cb) =>
      cb(
        null,
        typeof origin === "string" && config.ALLOWED_ORIGINS.includes(origin),
      ),
    credentials: false,
    methods: ["GET", "POST"],
    allowedHeaders: ["Content-Type", "Authorization"],
  });
  app.addHook("onRequest", async (request, reply) => {
    reply.headers({ "x-request-id": request.id, "cache-control": "no-store" });
  });
  app.setErrorHandler((error, request, reply) => {
    const known =
      error instanceof ApiError
        ? error
        : error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2002"
          ? new ApiError(409, "ALREADY_EXISTS")
          : typeof error === "object" &&
              error !== null &&
              "statusCode" in error &&
              typeof error.statusCode === "number" &&
              error.statusCode >= 400 &&
              error.statusCode < 500
            ? new ApiError(error.statusCode, "INVALID_REQUEST")
            : new ApiError(503, "SERVICE_UNAVAILABLE");
    if (known.status >= 500)
      request.log.warn({
        event: "request_failed",
        code: known.code,
        route: request.routeOptions.url,
      });
    if (known.retryAfter) reply.header("retry-after", known.retryAfter);
    void reply.code(known.status).send({
      error: {
        code: known.code,
        request_id: request.id,
        retry_after: known.retryAfter,
      },
    });
  });
  app.setNotFoundHandler((request, reply) =>
    reply
      .code(404)
      .send({ error: { code: "NOT_FOUND", request_id: request.id } }),
  );
  app.get("/health/live", async () => ({ status: "ok" }));
  app.get("/health/ready", async (_, reply) => {
    const checks = await Promise.allSettled([
      db.engineSettings.findUnique({
        where: { id: 1 },
        select: { workerHeartbeat: true, paused: true },
      }),
      cache.ping(),
    ]);
    const heartbeat =
      checks[0].status === "fulfilled" && checks[0].value?.workerHeartbeat;
    const worker = Boolean(heartbeat && Date.now() - +heartbeat < 30_000);
    const unpaused =
      checks[0].status === "fulfilled" && !checks[0].value?.paused;
    const ready =
      checks.every((check) => check.status === "fulfilled") &&
      worker &&
      unpaused &&
      provider.ready();
    return reply
      .code(ready ? 200 : 503)
      .send({ status: ready ? "ready" : "unavailable" });
  });
  app.get("/openapi.json", async () => openApi);
  await app.register(
    async (control) => {
      control.addHook("onRequest", async (request) =>
        browserGuard(request, config),
      );
      authRoutes(control, config, cache);
      controlRoutes(
        control,
        config,
        cache,
        () => provider.ready() && cache.status === "ready",
        dependencies.loadApps,
      );
    },
    { prefix: "/control" },
  );
  gateway(app, config, cache, provider);
  return app;
}
