import { afterAll, afterEach, beforeEach, expect, it } from "vitest";
import { KnownProviderRejection } from "../../packages/ai-provider/src/index";
import { utcWindows } from "../../packages/configuration/src/index";
import {
  fakeApps,
  fakeProvider,
  localFixture,
  sample,
  DEMO_PASSWORD,
  changedPassword,
} from "../support/fixture";

let f: Awaited<ReturnType<typeof localFixture>>;
beforeEach(async () => {
  f = await localFixture();
});
afterEach(async () => {
  await f?.close();
});
afterAll(async () => {
  const { db } = await import("../../packages/database/src/index");
  await db.$disconnect();
});

it("authenticates dashboard roles, forces a temporary password change, and revokes sessions on change", async () => {
  const created = await f.control("developers", "POST", f.asAdmin, {
    email: "new@fixture.test",
    password: DEMO_PASSWORD,
  });
  expect(created.statusCode).toBe(201);
  const login = await f.control("auth/login", "POST", "", {
    email: "new@fixture.test",
    password: DEMO_PASSWORD,
  });
  expect(login.json().mustChangePassword).toBe(true);
  const session = login.cookies
    .map(({ name, value }) => name + "=" + value)
    .join("; ");
  expect((await f.control("settings", "GET", session)).json().error.code).toBe(
    "PASSWORD_CHANGE_REQUIRED",
  );
  expect(
    (
      await f.control("auth/password", "POST", session, {
        current: DEMO_PASSWORD,
        password: changedPassword,
      })
    ).statusCode,
  ).toBe(204);
  expect((await f.control("auth/me", "GET", session)).statusCode).toBe(401);
  expect(
    (
      await f.control("auth/login", "POST", "", {
        email: "new@fixture.test",
        password: changedPassword,
      })
    ).json().role,
  ).toBe("DEVELOPER");
});
it("rotates refresh tokens and revokes a session if the used token is presented again", async () => {
  const refresh = await f.control("auth/refresh", "POST", f.asDev);
  expect(refresh.statusCode).toBe(200);
  const session = refresh.cookies
    .map(({ name, value }) => name + "=" + value)
    .join("; ");
  expect(session).not.toBe(f.asDev);
  expect((await f.control("auth/refresh", "POST", f.asDev)).statusCode).toBe(
    401,
  );
  expect((await f.control("auth/me", "GET", session)).statusCode).toBe(401);
});
it("synchronizes metadata and preserves historical keys and disabled local access", async () => {
  const key = await f.setupApp();
  const result = await f.infer(key);
  expect(result.statusCode).toBe(200);
  await f.settle();
  f.source({
    mini_apps: [
      { ...fakeApps[0], name: "Renamed" },
      { ...fakeApps[1], id: "third" },
    ],
  });
  expect((await f.sync()).json()).toMatchObject({
    added: 1,
    updated: 1,
    disabled: 1,
  });
  expect((await f.keyAction("reveal")).json().key).toBe(key);
  await f.activate("sample", { enabled: false });
  f.source({ mini_apps: fakeApps });
  await f.sync();
  expect((await f.infer(key)).json().error.code).toBe("APP_DISABLED");
  expect(await f.db.usageRecord.count()).toBe(1);
  expect(
    (await f.db.miniApp.findUniqueOrThrow({ where: { id: "sample" } })).enabled,
  ).toBe(false);
});
it("preserves the previous list on invalid or failed synchronization", async () => {
  await f.setupApp();
  const before = await f.db.miniApp.findMany({ orderBy: { id: "asc" } });
  f.source({
    mini_apps: [{ ...fakeApps[0], name: "Would change" }, { id: "broken" }],
  });
  expect((await f.sync()).json().error.code).toBe("SYNC_INVALID_RESPONSE");
  expect(await f.db.miniApp.findMany({ orderBy: { id: "asc" } })).toEqual(
    before,
  );
  expect(await f.db.syncRun.count({ where: { success: false } })).toBe(1);
  expect(await f.db.auditLog.count({ where: { action: "SYNC_FAILED" } })).toBe(
    1,
  );
});
it("enforces per-user and per-app UTC daily quotas", async () => {
  const key = await f.setupApp();
  await f.activate("sample", { dailyLimit: 2, userDailyLimit: 1 });
  expect((await f.infer(key)).statusCode).toBe(200);
  const userLimit = await f.infer(key);
  expect(userLimit.json().error.code).toBe("DAILY_USER_LIMIT_EXCEEDED");
  expect(Number(userLimit.headers["retry-after"])).toBeGreaterThan(0);
  expect(
    (await f.infer(key, { ...sample, user_id: "second" })).statusCode,
  ).toBe(200);
  expect(
    (await f.infer(key, { ...sample, user_id: "third" })).json().error.code,
  ).toBe("DAILY_APP_LIMIT_EXCEEDED");
});
it("settles provider-reported cost once and persists only usage metadata", async () => {
  const key = await f.setupApp();
  const result = await f.infer(key);
  expect(result.json().usage).toMatchObject({
    prompt_tokens: 10,
    completion_tokens: 2,
    cost_usd: "0.000000900000",
  });
  await Promise.all([f.settle(), f.settle()]);
  const stored = await f.db.usageRecord.findUniqueOrThrow({
    where: { requestId: result.json().id },
  });
  expect(stored.cost).toBe(900_000n);
  expect(Object.values(stored)).not.toContain(sample.messages[0].content);
  expect(Object.values(stored)).not.toContain("أهلاً");
  const period = await f.db.budgetPeriod.findFirstOrThrow();
  expect(period.spent).toBe(900_000n);
  expect(period.reserved).toBe(0n);
});
it("reserves the $8 budget across simultaneous requests and across engine instances", async () => {
  const key = await f.setupApp();
  const { month } = utcWindows(new Date());
  const limit = f.config.MONTHLY_BUDGET_USD;
  await f.db.budgetPeriod.create({
    data: { start: month, limit, spent: limit - 260_000_000n },
  });
  const second = await f.secondServer();
  function gate() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }
  const started = gate();
  const release = gate();
  const provider = fakeProvider();
  f.provider(
    fakeProvider({
      async *complete(...args) {
        started.resolve();
        await release.promise;
        yield* provider.complete(...args);
      },
    }),
  );
  const admitted = f.infer(key);
  try {
    await started.promise;
    const rejected = await Promise.all(
      Array.from({ length: 7 }, (_, i) =>
        f.infer(key, sample, i % 2 ? second : f.app),
      ),
    );
    expect(
      rejected.map((res) => [res.statusCode, res.json().error.code]),
    ).toEqual(Array(7).fill([429, "MONTHLY_BUDGET_EXCEEDED"]));
    const period = await f.db.budgetPeriod.findFirstOrThrow();
    expect(period.reserved).toBeGreaterThan(0n);
    expect(period.spent + period.reserved <= limit).toBe(true);
  } finally {
    release.resolve();
    try {
      expect((await admitted).statusCode).toBe(200);
    } finally {
      await second.close();
    }
  }
});
it("releases a known provider rejection and reports sanitized errors", async () => {
  const key = await f.setupApp();
  f.provider(
    fakeProvider({
      async *complete() {
        yield* [];
        throw new KnownProviderRejection();
      },
    }),
  );
  const response = await f.infer(key);
  expect(response.statusCode).toBe(502);
  expect(response.json().error.code).toBe("PROVIDER_ERROR");
  await f.settle();
  expect((await f.db.budgetPeriod.findFirstOrThrow()).reserved).toBe(0n);
});
it("preserves missing cost through a simulated engine restart and reconciles by generation ID", async () => {
  const key = await f.setupApp();
  f.provider(
    fakeProvider({
      async *complete() {
        yield { generation: "fixture-recover", content: "fixture" };
        yield { done: true };
      },
    }),
  );
  const result = await f.infer(key);
  expect(result.json().usage).toBeNull();
  await f.app.close();
  expect((await f.db.usageRecord.findFirstOrThrow()).cost).toBeNull();
  expect((await f.db.budgetPeriod.findFirstOrThrow()).reserved > 0n).toBe(true);
  await f.db.usageJob.update({
    where: { id: result.json().id },
    data: { nextAttempt: new Date(0) },
  });
  const restarted = await f.secondServer();
  try {
    expect((await f.db.usageRecord.findFirstOrThrow()).cost).toBeNull();
    const analytics = await restarted.inject({
      url: "/control/analytics",
      headers: { ...f.headers, cookie: f.asAdmin },
    });
    expect(analytics.statusCode).toBe(200);
    expect((await f.db.usageRecord.findFirstOrThrow()).cost).toBe(900_000n);
    expect((await f.db.budgetPeriod.findFirstOrThrow()).reserved).toBe(0n);
  } finally {
    await restarted.close();
  }
});
it("streams bytes before completion and leaves an interrupted generation recoverable", async () => {
  const key = await f.setupApp();
  f.provider(
    fakeProvider({
      async *complete() {
        yield { generation: "interrupted", content: "أول" };
        throw new Error("fixture transport interruption");
      },
    }),
  );
  const response = await f.infer(key, { ...sample, stream: true });
  expect(response.headers["content-type"]).toContain("text/event-stream");
  expect(response.body).toContain("أول");
  expect(response.body).toContain("PROVIDER_ERROR");
  expect(response.body).not.toContain("[DONE]");
  await f.settle();
  expect((await f.db.usageJob.findFirstOrThrow()).state).toBe("PENDING");
});

it("resets and restores a secondary administrator without reusing old sessions", async () => {
  const email = "second-admin@fixture.test";
  const create = (password: string, role = "ADMIN") =>
    f.control("developers", "POST", f.asAdmin, { email, password, role });
  const login = (password: string) =>
    f.control("auth/login", "POST", "", { email, password });
  const cookie = (response: Awaited<ReturnType<typeof login>>) =>
    response.cookies.map(({ name, value }) => name + "=" + value).join("; ");
  expect((await create(DEMO_PASSWORD)).statusCode).toBe(201);
  const user = await f.db.account.findUniqueOrThrow({ where: { email } });
  const endpoint = "developers/" + user.id + "/";
  const initial = await login(DEMO_PASSWORD);
  expect(initial.statusCode).toBe(200);
  expect(initial.json()).toMatchObject({
    role: "ADMIN",
    mustChangePassword: true,
  });
  expect(
    (
      await f.control(endpoint + "reset", "POST", f.asAdmin, {
        password: changedPassword,
      })
    ).statusCode,
  ).toBe(200);
  expect((await login(DEMO_PASSWORD)).statusCode).toBe(401);
  const stale = await f.control("auth/me", "GET", cookie(initial));
  expect(stale.statusCode).toBe(401);
  const replacement = await login(changedPassword);
  expect(replacement.statusCode).toBe(200);
  expect(replacement.json().mustChangePassword).toBe(true);
  const duplicate = await create(DEMO_PASSWORD);
  expect(duplicate.json().error.code).toBe("ALREADY_EXISTS");
  const deleted = await f.control(endpoint + "delete", "POST", f.asAdmin);
  expect(deleted.statusCode).toBe(200);
  expect((await login(changedPassword)).statusCode).toBe(403);
  const wrongRole = await create(DEMO_PASSWORD, "DEVELOPER");
  expect(wrongRole.json().error.code).toBe("ACCOUNT_ROLE_MISMATCH");
  expect((await create(DEMO_PASSWORD)).statusCode).toBe(201);
  const restored = await f.db.account.findUniqueOrThrow({ where: { email } });
  expect(restored).toMatchObject({
    id: user.id,
    role: "ADMIN",
    status: "ACTIVE",
    mustChangePassword: true,
  });
  expect(await f.db.account.count({ where: { email } })).toBe(1);
  const revoked = await f.control("auth/me", "GET", cookie(replacement));
  expect(revoked.statusCode).toBe(401);
  expect((await login(changedPassword)).statusCode).toBe(401);
  const restoredLogin = await login(DEMO_PASSWORD);
  expect(restoredLogin.statusCode).toBe(200);
  expect(restoredLogin.json().mustChangePassword).toBe(true);
  const audits = await f.db.auditLog.findMany({ where: { target: user.id } });
  expect(audits.map(({ action }) => action)).toEqual(
    expect.arrayContaining([
      "ADMIN_CREATED",
      "ADMIN_RESET",
      "ADMIN_DELETE",
      "ADMIN_RESTORED",
    ]),
  );
});

it("restores a deleted developer and protects the founding administrator", async () => {
  const email = "peer-admin@fixture.test";
  expect(
    (
      await f.control("developers", "POST", f.asAdmin, {
        email,
        password: DEMO_PASSWORD,
        role: "ADMIN",
      })
    ).statusCode,
  ).toBe(201);
  await f.db.account.update({
    where: { email },
    data: { mustChangePassword: false },
  });
  const login = await f.control("auth/login", "POST", "", {
    email,
    password: DEMO_PASSWORD,
  });
  const peer = login.cookies
    .map(({ name, value }) => name + "=" + value)
    .join("; ");
  expect(
    (
      await f.control("developers/" + f.admin.id + "/reset", "POST", peer, {
        password: changedPassword,
      })
    ).statusCode,
  ).toBe(403);
  expect(
    (
      await f.control("developers", "POST", peer, {
        email: "unapproved@fixture.test",
        password: DEMO_PASSWORD,
        role: "ADMIN",
      })
    ).statusCode,
  ).toBe(403);
  const endpoint = "developers/" + f.developer.id + "/delete";
  const deleted = await f.control(endpoint, "POST", peer);
  expect(deleted.statusCode).toBe(200);
  expect(
    (
      await f.control("developers", "POST", peer, {
        email: f.developer.email,
        password: changedPassword,
      })
    ).statusCode,
  ).toBe(201);
  expect((await f.control("auth/me", "GET", f.asDev)).statusCode).toBe(401);
  expect(
    await f.db.account.findUnique({ where: { email: f.developer.email } }),
  ).toMatchObject({
    id: f.developer.id,
    status: "ACTIVE",
    role: "DEVELOPER",
    mustChangePassword: true,
  });
});
