import type { Prisma } from "@prisma/client";
import {
  imagePromptTokenBound,
  type Message,
} from "../../../packages/ai-provider/src/index";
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
import { chatBodyLimit } from "../../../packages/contracts/src/service-limits";
import { db, transaction, type Tx } from "../../../packages/database/src/index";
import {
  appSpend,
  cent,
  policyState,
  supportedFormats,
} from "./service-policy";
import {
  assertMediaLimits,
  assertModality,
  attachmentFor,
  prepareInput,
  rejectUnsupportedTypes,
  type PreparedInput,
} from "./media";
import { equal, fingerprint } from "../../../packages/security/src/index";
import type { KeyCache } from "./key-cache";

const secondsUntil = (target: Date, at: Date) =>
  Math.max(1, Math.ceil((+target - +at) / 1_000));
export async function findKey(
  cache: KeyCache,
  config: Config,
  bearer: string | undefined,
) {
  const value = /^Bearer (alsaf_live_[A-Za-z0-9_-]{43})$/.exec(
    bearer ?? "",
  )?.[1];
  if (!value) throw new ApiError(401, "INVALID_API_KEY");
  const digest = fingerprint(config.KEYS_FINGERPRINT_SECRET, value);
  const cached = cache.get(digest);
  if (cached) return { keyId: cached, digest };
  const key = await db.appKey.findUnique({
    where: { fingerprint: digest },
    select: { id: true },
  });
  if (!key) throw new ApiError(401, "INVALID_API_KEY");
  cache.remember(digest, key.id);
  return { keyId: key.id, digest };
}
export type KeyLookup = Awaited<ReturnType<typeof findKey>>;

export function compose(
  input: { messages: Message[]; max_tokens?: number },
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
  modality: PreparedInput["modality"] = "TEXT",
) {
  const bytes = messages.reduce(
    (total, message) =>
      total +
      (typeof message.content === "string"
        ? Buffer.byteLength(message.content)
        : message.content.reduce(
            (sum, part) =>
              sum + (part.type === "text" ? Buffer.byteLength(part.text) : 0),
            0,
          )),
    0,
  );
  if (modality === "TEXT" && bytes > config.MAX_INPUT_BYTES)
    throw new ApiError(400, "INVALID_REQUEST");
  // Vision uses the verified endpoint's full context as the upper bound.
  const conservativePrompt =
    modality === "IMAGE"
      ? imagePromptTokenBound
      : bytes * 2 + messages.length * 64 + 512;
  return (
    BigInt(conservativePrompt) * config.PROMPT_PRICE_CEILING_USD +
    BigInt(output) * config.OUTPUT_PRICE_CEILING_USD
  );
}

async function activeKey(client: Tx, key: KeyLookup, payload?: unknown) {
  const stored = await client.appKey.findUnique({
    where: { id: key.keyId },
    include: { app: { include: { settings: true, servicePolicy: true } } },
  });
  if (!stored || !equal(key.digest, stored.fingerprint))
    throw new ApiError(401, "INVALID_API_KEY");
  if (
    payload &&
    typeof payload === "object" &&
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
  return { ...stored, app: { ...stored.app, settings: stored.app.settings } };
}

async function lockKeyApp(tx: Tx, key: KeyLookup) {
  const rows = await tx.$queryRaw<
    { appId: string }[]
  >`SELECT "appId" FROM "AppKey" WHERE id=${key.keyId}::uuid`;
  if (!rows.length) throw new ApiError(401, "INVALID_API_KEY");
  // Every app/key/policy mutation takes the app row first.
  await tx.$queryRaw`SELECT id FROM "MiniApp" WHERE id=${rows[0].appId} FOR SHARE`;
}

export async function capabilities(
  key: KeyLookup,
  config: Config,
  providerReady: boolean,
) {
  return transaction(async (tx) => {
    await lockKeyApp(tx, key);
    const { app, appId } = await activeKey(tx, key);
    const { month } = utcWindows(new Date());
    const [current, period, consumed] = await Promise.all([
      tx.engineSettings.findUnique({
        where: { id: 1 },
        select: { paused: true },
      }),
      tx.budgetPeriod.findUnique({ where: { start: month } }),
      appSpend(tx, appId, month),
    ]);
    const state = policyState(
      config,
      app.settings,
      app.servicePolicy,
      providerReady && !current?.paused,
    );
    const budget =
      (period?.limit ?? config.MONTHLY_BUDGET_USD) -
      (period?.spent ?? 0n) -
      (period?.reserved ?? 0n);
    const appBudget =
      BigInt(state.effective.limits.monthlyCents) * cent - consumed;
    const available = budget < appBudget ? budget : appBudget;
    const image =
      state.effective.capabilities.image &&
      available >=
        BigInt(imagePromptTokenBound) * config.PROMPT_PRICE_CEILING_USD +
          config.OUTPUT_PRICE_CEILING_USD;
    const document = state.effective.capabilities.document && available > 0n;
    return {
      app_id: appId,
      model: config.AI_MODEL,
      output: ["text"],
      modalities: {
        text: state.available.text && available > 0n,
        image,
        document,
        audio: false,
        video: false,
      },
      max_request_bytes: chatBodyLimit,
      max_attachments_per_request: image || document ? 1 : 0,
      available: state.available,
      limits: state.effective.limits,
      formats: supportedFormats,
      budget: {
        remaining_usd: Number(available > 0n ? available : 0n) / 1e12,
        window: "monthly",
      },
    };
  });
}

function rawTextBytes(input: Chat) {
  return input.messages.reduce(
    (total, { content }) =>
      total +
      (typeof content === "string"
        ? Buffer.byteLength(content)
        : content.reduce(
            (sum, part) =>
              sum +
              (part.type === "text" ? Buffer.byteLength(part.text) + 1 : 0),
            0,
          )),
    0,
  );
}

export async function admit(
  payload: unknown,
  key: KeyLookup,
  config: Config,
  requestId: string,
  begin: number,
  providerReady: boolean,
  now = new Date(),
  signal?: AbortSignal,
) {
  const { day, month, nextDay, nextMonth } = utcWindows(now);
  const monthKey = month.toISOString().slice(0, 10);
  const retryDaily = secondsUntil(nextDay, now);
  const retryMonthly = secondsUntil(nextMonth, now);
  // Perform attachment validation/extraction outside the transaction and revalidate
  // against the latest limits under the app lock before taking any quota.
  let prepared: PreparedInput | undefined;
  if (
    payload &&
    typeof payload === "object" &&
    "messages" in payload &&
    Array.isArray(payload.messages) &&
    payload.messages
      .slice(0, 33)
      .some((message) => Array.isArray(message?.content))
  ) {
    const stored = await activeKey(db, key, payload);
    rejectUnsupportedTypes(payload);
    const input = parse(chat, payload);
    prepared = await prepareInput(
      input,
      attachmentFor(input),
      policyState(
        config,
        stored.app.settings,
        stored.app.servicePolicy,
        providerReady,
      ),
      signal,
    );
  }
  return transaction(async (tx) => {
    await lockKeyApp(tx, key);
    const stored = await activeKey(tx, key, payload);
    const input = parse(chat, payload);
    if (!providerReady) throw new ApiError(503, "SERVICE_UNAVAILABLE");
    const engine = await tx.engineSettings.findUnique({ where: { id: 1 } });
    if (engine?.paused) throw new ApiError(503, "SERVICE_UNAVAILABLE");
    const state = policyState(
      config,
      stored.app.settings,
      stored.app.servicePolicy,
      providerReady,
    );
    const { limits } = state.effective;
    const normalized =
      prepared ?? (await prepareInput(input, { modality: "TEXT" }, state));
    assertModality(normalized.modality, state);
    if (normalized.media)
      assertMediaLimits(normalized.modality, normalized.media, state);
    const global = engine?.instructions ?? "";
    const local = stored.app.settings.instructions;
    if (
      rawTextBytes(input) +
        Buffer.byteLength([global, local].filter(Boolean).join("\n\n")) >
      limits.textBytes
    )
      throw new ApiError(
        limits.textBytes === config.MAX_INPUT_BYTES ? 400 : 413,
        limits.textBytes === config.MAX_INPUT_BYTES
          ? "INVALID_REQUEST"
          : "TEXT_TOO_LARGE",
      );
    if (signal?.aborted) throw new ApiError(499, "CLIENT_DISCONNECTED");
    const request = compose(
      { messages: normalized.messages, max_tokens: input.max_tokens },
      global,
      local,
      limits.outputTokens,
    );
    const estimate = estimateCost(
      request.messages,
      request.maxTokens,
      config,
      normalized.modality,
    );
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
    if ((appCount?.count ?? 0) >= limits.dailyApp)
      throw new ApiError(429, "DAILY_APP_LIMIT_EXCEEDED", retryDaily);
    const userCount = await tx.dailyUserCounter.findUnique({
      where: { day_appId_userId: user },
    });
    if ((userCount?.count ?? 0) >= limits.dailyUser)
      throw new ApiError(429, "DAILY_USER_LIMIT_EXCEEDED", retryDaily);
    const activeJobs = {
      state: { in: ["RESERVED", "DISPATCHED"] },
      nextAttempt: { gt: now },
    } satisfies Prisma.UsageJobWhereInput;
    const active = await tx.usageJob.count({ where: activeJobs });
    if (active >= config.MAX_CONCURRENT_REQUESTS)
      throw new ApiError(429, "CONCURRENCY_LIMIT_EXCEEDED", 1);
    if (
      limits.concurrent < config.MAX_CONCURRENT_REQUESTS &&
      (await tx.usageJob.count({
        where: { ...activeJobs, appId: stored.appId },
      })) >= limits.concurrent
    )
      throw new ApiError(429, "APP_CONCURRENCY_LIMIT_EXCEEDED", 1);
    if (normalized.modality !== "TEXT") {
      const mediaToday = {
        appId: stored.appId,
        createdAt: { gte: day, lt: nextDay },
        modality: { not: "TEXT" },
      } satisfies Prisma.UsageJobWhereInput;
      if (
        (await tx.usageJob.count({ where: mediaToday })) >= limits.dailyMediaApp
      )
        throw new ApiError(429, "DAILY_APP_MEDIA_LIMIT_EXCEEDED", retryDaily);
      if (
        (await tx.usageJob.count({
          where: { ...mediaToday, userId: input.user_id },
        })) >= limits.dailyMediaUser
      )
        throw new ApiError(429, "DAILY_USER_MEDIA_LIMIT_EXCEEDED", retryDaily);
    }
    if (
      period.spent + period.reserved >= period.limit ||
      period.spent + period.reserved + estimate > period.limit
    )
      throw new ApiError(429, "MONTHLY_BUDGET_EXCEEDED", retryMonthly);
    if (
      limits.monthlyCents < 800 &&
      (await appSpend(tx, stored.appId, month)) + estimate >
        BigInt(limits.monthlyCents) * cent
    )
      throw new ApiError(429, "APP_MONTHLY_BUDGET_EXCEEDED", retryMonthly);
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
        modality: normalized.modality,
        gatewayMs: Math.round(performance.now() - begin),
        nextAttempt: new Date(+now + 60_000),
      },
    });
    return { ...request, stream: input.stream, estimate };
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
