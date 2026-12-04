import type { Prisma } from "@prisma/client";
import { type Message } from "../../../packages/ai-provider/src/index";
import {
  type Config,
  utcWindows,
} from "../../../packages/configuration/src/index";
import {
  ApiError,
  chat,
  parse,
  type Chat,
} from "../../../packages/contracts/src/index";
import { db, transaction } from "../../../packages/database/src/index";
import { equal, fingerprint } from "../../../packages/security/src/index";
import type { Cache } from "./redis";

const secondsUntil = (target: Date, at: Date) =>
  Math.max(1, Math.ceil((+target - +at) / 1_000));
export const authCacheKey = (digest: string) => "key:" + digest;
export async function findKey(
  cache: Cache,
  config: Config,
  bearer: string | undefined,
) {
  const value = /^Bearer (alsaf_live_[A-Za-z0-9_-]{43})$/.exec(
    bearer ?? "",
  )?.[1];
  if (!value) throw new ApiError(401, "INVALID_API_KEY");
  const digest = fingerprint(config.KEYS_FINGERPRINT_SECRET, value);
  const cacheKey = authCacheKey(digest);
  const cached = await cache.get(cacheKey);
  if (cached && /^[a-f0-9-]{36}$/.test(cached))
    return { keyId: cached, digest };
  const key = await db.appKey.findUnique({
    where: { fingerprint: digest },
    select: { id: true },
  });
  if (!key) throw new ApiError(401, "INVALID_API_KEY");
  await cache.set(cacheKey, key.id, "EX", 60);
  return { keyId: key.id, digest };
}
export type KeyLookup = Awaited<ReturnType<typeof findKey>>;

export function compose(
  input: Chat,
  global: string,
  local: string,
  cap: number,
) {
  const messages: Message[] = [...input.messages];
  const instructions = [global, local].filter(Boolean).join("\n\n");
  if (instructions) messages.unshift({ role: "system", content: instructions });
  return { messages, maxTokens: Math.min(input.max_tokens ?? cap, cap) };
}

export function estimateCost(
  messages: Message[],
  output: number,
  config: Config,
) {
  const bytes = messages.reduce(
    (total, message) => total + Buffer.byteLength(message.content),
    0,
  );
  if (bytes > config.MAX_INPUT_BYTES)
    throw new ApiError(400, "INVALID_REQUEST");
  const conservativePrompt = bytes * 2 + messages.length * 64 + 512;
  return (
    BigInt(conservativePrompt) * config.PROMPT_PRICE_CEILING_USD +
    BigInt(output) * config.OUTPUT_PRICE_CEILING_USD
  );
}

export function admit(
  payload: unknown,
  key: KeyLookup,
  config: Config,
  requestId: string,
  begin: number,
  providerReady: boolean,
  now = new Date(),
) {
  const { day, month, nextDay, nextMonth } = utcWindows(now);
  const monthKey = month.toISOString().slice(0, 10);
  const retryDaily = secondsUntil(nextDay, now);
  const retryMonthly = secondsUntil(nextMonth, now);
  return transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      { appId: string }[]
    >`SELECT "appId" FROM "AppKey" WHERE id = ${key.keyId}::uuid`;
    if (!rows.length) throw new ApiError(401, "INVALID_API_KEY");
    // Every app/key mutation takes the app row first. A cache hit never bypasses this lock.
    await tx.$queryRaw`SELECT id FROM "MiniApp" WHERE id = ${rows[0].appId} FOR SHARE`;
    const stored = await tx.appKey.findUniqueOrThrow({
      where: { id: key.keyId },
      include: { app: { include: { settings: true } } },
    });
    if (!equal(key.digest, stored.fingerprint))
      throw new ApiError(401, "INVALID_API_KEY");
    if (
      typeof payload === "object" &&
      payload !== null &&
      "app_id" in payload &&
      typeof payload.app_id === "string" &&
      payload.app_id !== stored.appId
    )
      throw new ApiError(403, "APP_ID_MISMATCH");
    if (stored.status === "REVOKED") throw new ApiError(401, "API_KEY_REVOKED");
    if (
      stored.status !== "ACTIVE" ||
      !stored.app.enabled ||
      stored.app.sourceStatus !== "ACTIVE" ||
      !stored.app.settings
    )
      throw new ApiError(403, "APP_DISABLED");

    const input = parse(chat, payload);
    if (!providerReady) throw new ApiError(503, "SERVICE_UNAVAILABLE");
    const engine = await tx.engineSettings.findUnique({ where: { id: 1 } });
    if (engine?.paused) throw new ApiError(503, "SERVICE_UNAVAILABLE");
    await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(683114903)`;
    await tx.$executeRaw`INSERT INTO "BudgetPeriod" ("start", "limit") VALUES (${monthKey}::date, ${config.MONTHLY_BUDGET_USD}) ON CONFLICT ("start") DO NOTHING`;
    const [period] = await tx.$queryRaw<
      { spent: bigint; reserved: bigint; limit: bigint }[]
    >`SELECT spent, reserved, "limit" FROM "BudgetPeriod" WHERE "start" = ${monthKey}::date FOR UPDATE`;
    const app = { day, appId: stored.appId };
    const user = { ...app, userId: input.user_id };
    const appCount = await tx.dailyAppCounter.findUnique({
      where: { day_appId: app },
    });
    if ((appCount?.count ?? 0) >= stored.app.settings.dailyLimit)
      throw new ApiError(429, "DAILY_APP_LIMIT_EXCEEDED", retryDaily);
    const userCount = await tx.dailyUserCounter.findUnique({
      where: { day_appId_userId: user },
    });
    if ((userCount?.count ?? 0) >= stored.app.settings.userDailyLimit)
      throw new ApiError(429, "DAILY_USER_LIMIT_EXCEEDED", retryDaily);
    const active = await tx.usageJob.count({
      where: {
        state: { in: ["RESERVED", "DISPATCHED"] },
        nextAttempt: { gt: now },
      },
    });
    if (active >= config.MAX_CONCURRENT_REQUESTS)
      throw new ApiError(429, "CONCURRENCY_LIMIT_EXCEEDED", 1);
    const request = compose(
      input,
      engine?.instructions ?? "",
      stored.app.settings.instructions,
      Math.min(stored.app.settings.maxOutput, config.MAX_OUTPUT_TOKENS),
    );
    const estimate = estimateCost(request.messages, request.maxTokens, config);
    if (
      period.spent + period.reserved >= period.limit ||
      period.spent + period.reserved + estimate > period.limit
    )
      throw new ApiError(429, "MONTHLY_BUDGET_EXCEEDED", retryMonthly);
    await tx.dailyAppCounter.upsert({
      where: { day_appId: app },
      create: { ...app, count: 1 },
      update: { count: { increment: 1 } },
    });
    await tx.dailyUserCounter.upsert({
      where: { day_appId_userId: user },
      create: { ...user, count: 1 },
      update: { count: { increment: 1 } },
    });
    await tx.budgetPeriod.update({
      where: { start: month },
      data: { reserved: { increment: estimate } },
    });
    await tx.usageJob.create({
      data: {
        id: requestId,
        periodStart: month,
        appId: stored.appId,
        userId: input.user_id,
        estimate,
        gatewayMs: Math.round(performance.now() - begin),
        nextAttempt: new Date(+now + 60_000),
      },
    });
    return { ...request, stream: input.stream };
  });
}
export async function markDispatched(id: string, timeout: number) {
  const result = await db.usageJob.updateMany({
    where: { id, state: "RESERVED", nextAttempt: { gt: new Date() } },
    data: {
      state: "DISPATCHED",
      nextAttempt: new Date(Date.now() + timeout + 60_000),
    },
  });
  if (!result.count) throw new ApiError(503, "SERVICE_UNAVAILABLE");
}
export async function rememberGeneration(id: string, generation: string) {
  await db.usageJob.updateMany({
    where: { id, state: "DISPATCHED", generation: null },
    data: { generation },
  });
}
export async function enqueueSettlement(
  id: string,
  result: Pick<
    Prisma.UsageJobUncheckedUpdateManyInput,
    | "outcome"
    | "latencyMs"
    | "firstTokenMs"
    | "cost"
    | "inputTokens"
    | "outputTokens"
  >,
) {
  await db.usageJob.updateMany({
    where: { id, state: "DISPATCHED" },
    data: { ...result, state: "READY", nextAttempt: new Date() },
  });
}
