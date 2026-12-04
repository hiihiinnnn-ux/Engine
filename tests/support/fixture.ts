import { randomBytes, createHash } from "node:crypto";
import { configuration } from "../../packages/configuration/src/index";
import type { Provider } from "../../packages/ai-provider/src/index";
import { passwordHash } from "../../packages/security/src/index";

export const DEMO_PASSWORD =
  "fixture " +
  createHash("sha256").update("first-login").digest("hex").slice(0, 20);
export const changedPassword = DEMO_PASSWORD + " changed";
export const sample = {
  app_id: "sample",
  user_id: "student-fixture",
  messages: [{ role: "user", content: "Explain a loop in Iraqi Arabic" }],
};
const secret = () => randomBytes(32).toString("base64url");
export function testEnvironment(
  options: Record<string, string | undefined> = {},
) {
  const database = process.env.TEST_DATABASE_URL;
  const redis = process.env.TEST_REDIS_URL;
  if (!database || !redis)
    throw new Error(
      "Set TEST_DATABASE_URL and TEST_REDIS_URL to isolated test services",
    );
  const url = new URL(database);
  if (
    !["127.0.0.1", "localhost"].includes(url.hostname) ||
    url.pathname !== "/alsaf_test"
  )
    throw new Error("Tests require the loopback alsaf_test database");
  const cache = new URL(redis);
  if (!["127.0.0.1", "localhost"].includes(cache.hostname))
    throw new Error("Tests require loopback Redis");
  process.env.DATABASE_URL = database;
  process.env.DIRECT_DATABASE_URL = database;
  return {
    NODE_ENV: "test",
    APP_ENVIRONMENT: "test",
    DATABASE_URL: database,
    DIRECT_DATABASE_URL: database,
    REDIS_URL: redis,
    KEYS_ENCRYPTION_SECRET: secret(),
    KEYS_FINGERPRINT_SECRET: secret(),
    ACCESS_TOKEN_SECRET: secret(),
    REFRESH_TOKEN_SECRET: secret(),
    DASHBOARD_PROXY_SECRET: secret(),
    DASHBOARD_URL: "http://localhost:3000",
    ...options,
  };
}
export const fakeProvider = (overrides: Partial<Provider> = {}): Provider => ({
  ready: () => true,
  async *complete() {
    yield { generation: "fixture-" + secret(), content: "أهلاً" };
    yield { usage: { inputTokens: 10, outputTokens: 2, cost: 900_000n } };
    yield { done: true };
  },
  reconcile: async () => ({ inputTokens: 10, outputTokens: 2, cost: 900_000n }),
  close: async () => undefined,
  ...overrides,
});

export const fakeApps = [
  {
    id: "sample",
    name: "Alsaf Lab",
    description: "Learning support",
    logo_url: null,
    is_enabled: true,
    updated_at: "2026-12-04T00:00:00Z",
  },
  {
    id: "other",
    name: "Practice",
    description: "Practice questions",
    logo_url: null,
    is_enabled: true,
    updated_at: "2026-12-04T00:00:00Z",
  },
];

export async function resetFixture() {
  const { db } = await import("../../packages/database/src/index");
  await db.$executeRaw`TRUNCATE "AuditLog", "SyncRun", "RefreshToken", "Session", "Account", "UsageRecord", "UsageJob", "BudgetPeriod", "DailyUserCounter", "DailyAppCounter", "AppKey", "AppSettings", "MiniApp", "EngineSettings"`;
  const digest = await passwordHash(DEMO_PASSWORD);
  const admin = await db.account.create({
    data: {
      email: "admin@fixture.test",
      role: "ADMIN",
      passwordHash: digest,
      mustChangePassword: false,
    },
  });
  const developer = await db.account.create({
    data: {
      email: "dev@fixture.test",
      role: "DEVELOPER",
      passwordHash: digest,
      mustChangePassword: false,
    },
  });
  return { db, admin, developer };
}

function cookies(newCookies: { name: string; value: string }[]) {
  return newCookies
    .map((cookie) => cookie.name + "=" + cookie.value)
    .join("; ");
}

export async function localFixture() {
  const config = configuration(testEnvironment());
  const { createServer } = await import("../../apps/engine/src/server");
  const { settleBatch } = await import("../../apps/worker/src/settle");
  const provider = fakeProvider();
  const state = await resetFixture();
  let currentProvider = provider;
  let source: unknown = { mini_apps: fakeApps };
  const delegated = fakeProvider({
    complete: (...args) => currentProvider.complete(...args),
    reconcile: (...args) => currentProvider.reconcile(...args),
  });
  const app = await createServer(config, {
    provider: delegated,
    loadApps: async () => source,
  });
  const headers = {
    origin: config.DASHBOARD_URL,
    "x-alsaf-csrf": "1",
    "x-alsaf-dashboard": config.DASHBOARD_PROXY_SECRET.toString("base64url"),
    "x-alsaf-client-ip": "127." + [...randomBytes(3)].join("."),
  };
  type RequestMethod = "GET" | "POST" | "PUT";
  const control = (
    path: string,
    method: RequestMethod = "GET",
    cookie = "",
    payload?: object,
    override = {},
  ) =>
    app.inject({
      url: "/control/" + path,
      method,
      headers: { ...headers, cookie, ...override },
      payload,
    });
  const login = async (who: "admin" | "dev") => {
    const result = await control("auth/login", "POST", "", {
      email: who + "@fixture.test",
      password: DEMO_PASSWORD,
    });
    if (result.statusCode !== 200)
      throw new Error("Test sign-in failed: " + result.body);
    return cookies(result.cookies);
  };
  const asAdmin = await login("admin");
  const asDev = await login("dev");
  const sync = () => control("applications/sync", "POST", asAdmin);
  const activate = (id = "sample", options = {}) =>
    control("applications/" + id, "PUT", asAdmin, {
      enabled: true,
      dailyLimit: 200,
      userDailyLimit: 20,
      maxOutput: 512,
      instructions: "",
      ...options,
    });
  const keyAction = (action: string, actor = asAdmin, id = "sample") =>
    control("applications/" + id + "/keys/" + action, "POST", actor);
  async function setupApp() {
    const synced = await sync();
    if (synced.statusCode !== 200)
      throw new Error("Fixture sync failed: " + synced.body);
    await activate();
    await keyAction("generate");
    const revealed = await keyAction("reveal");
    return revealed.json<{ key: string }>().key;
  }
  const infer = (key: string, input: object = sample, instance = app) =>
    instance.inject({
      url: "/v1/chat/completions",
      method: "POST",
      headers: { authorization: "Bearer " + key },
      payload: input,
    });
  return {
    ...state,
    app,
    config,
    headers,
    control,
    asAdmin,
    asDev,
    sync,
    activate,
    keyAction,
    setupApp,
    infer,
    source(value: unknown) {
      source = value;
    },
    provider(value: Provider) {
      currentProvider = value;
    },
    secondServer: () => createServer(config, { provider: delegated }),
    settle: (at?: Date) => settleBatch(delegated, at),
    async close() {
      await app.close();
      await state.db.$disconnect();
    },
  };
}
