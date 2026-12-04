import { afterEach, beforeEach, expect, it } from "vitest";
import { localFixture, sample, DEMO_PASSWORD } from "../support/fixture";

let f: Awaited<ReturnType<typeof localFixture>>;
beforeEach(async () => {
  f = await localFixture();
});
afterEach(async () => {
  await f?.close();
});

it("denies every administrator mutation and audit lookup for developers", async () => {
  await f.setupApp();
  const forbidden = await Promise.all([
    f.control("developers", "GET", f.asDev),
    f.control("developers", "POST", f.asDev),
    f.control("developers/" + f.developer.id + "/suspend", "POST", f.asDev),
    f.control("applications/sample", "PUT", f.asDev),
    f.control("applications/sync", "POST", f.asDev),
    f.keyAction("generate", f.asDev),
    f.keyAction("rotate", f.asDev),
    f.keyAction("revoke", f.asDev),
    f.control("settings", "PUT", f.asDev),
    f.control("audit", "GET", f.asDev),
  ]);
  expect(forbidden.map((res) => res.json().error.code)).toEqual(
    Array(forbidden.length).fill("FORBIDDEN"),
  );
  expect(
    (await f.control("settings", "GET", f.asDev)).json(),
  ).not.toHaveProperty("instructions");
});
it("allows audited developer reveal and copy without caching or leaking the key in audit", async () => {
  const key = await f.setupApp();
  for (const action of ["reveal", "copy"]) {
    const response = await f.keyAction(action, f.asDev);
    expect(response.json().key).toBe(key);
    expect(response.headers["cache-control"]).toBe("no-store");
  }
  const audits = await f.db.auditLog.findMany({
    where: { actorId: f.developer.id },
  });
  expect(audits.map(({ action }) => action)).toEqual(
    expect.arrayContaining(["KEY_REVEAL", "KEY_COPY"]),
  );
  expect(JSON.stringify(audits)).not.toContain(key);
  expect((await f.control("applications", "GET", f.asDev)).body).not.toContain(
    key,
  );
});
it("rejects a dashboard session at inference and a mini app credential at dashboard routes", async () => {
  const key = await f.setupApp();
  expect((await f.infer(f.asAdmin)).json().error.code).toBe("INVALID_API_KEY");
  expect(
    (
      await f.control("applications", "GET", "", undefined, {
        authorization: "Bearer " + key,
      })
    ).statusCode,
  ).toBe(401);
});
it("rejects stale sessions after suspension, even across engine instances", async () => {
  expect(
    (
      await f.control(
        "developers/" + f.developer.id + "/suspend",
        "POST",
        f.asAdmin,
      )
    ).statusCode,
  ).toBe(200);
  const second = await f.secondServer();
  try {
    expect(
      (
        await second.inject({
          url: "/control/auth/me",
          headers: { ...f.headers, cookie: f.asDev },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await f.control("auth/refresh", "POST", f.asDev)).json().error.code,
    ).toBe("ACCOUNT_DISABLED");
    expect(
      (
        await f.control(
          "developers/" + f.admin.id + "/delete",
          "POST",
          f.asAdmin,
        )
      ).statusCode,
    ).toBe(403);
  } finally {
    await second.close();
  }
});
it("invalidates warm keys on rotation and revocation across instances", async () => {
  const first = await f.setupApp();
  const second = await f.secondServer();
  try {
    expect((await f.infer(first, sample, second)).statusCode).toBe(200);
    expect((await f.keyAction("rotate")).statusCode).toBe(200);
    expect((await f.infer(first, sample, second)).json().error.code).toBe(
      "API_KEY_REVOKED",
    );
    const replacement = (await f.keyAction("reveal")).json().key;
    expect((await f.infer(replacement, sample, second)).statusCode).toBe(200);
    await f.keyAction("revoke");
    expect((await f.infer(replacement, sample, second)).json().error.code).toBe(
      "API_KEY_REVOKED",
    );
  } finally {
    await second.close();
  }
});
it("rejects cross-app identifiers and privileged inference fields", async () => {
  const key = await f.setupApp();
  expect(
    (await f.infer(key, { ...sample, app_id: "other" })).json().error.code,
  ).toBe("APP_ID_MISMATCH");
  for (const payload of [
    { ...sample, model: "override" },
    { ...sample, messages: [{ role: "system", content: "test" }] },
  ]) {
    expect((await f.infer(key, payload)).json().error.code).toBe(
      "INVALID_REQUEST",
    );
  }
  expect(await f.db.usageJob.count()).toBe(0);
});
it("checks the trusted browser proxy and same-origin CSRF on mutations", async () => {
  expect(
    (
      await f.control(
        "settings",
        "PUT",
        f.asAdmin,
        {},
        { origin: "https://example.test" },
      )
    ).json().error.code,
  ).toBe("CSRF_REQUIRED");
  expect(
    (
      await f.control("settings", "PUT", f.asAdmin, {}, { "x-alsaf-csrf": "0" })
    ).json().error.code,
  ).toBe("CSRF_REQUIRED");
  expect(
    (
      await f.control("settings", "GET", f.asAdmin, undefined, {
        "x-alsaf-dashboard": "untrusted",
      })
    ).statusCode,
  ).toBe(403);
});
it("limits repeated login attempts by email regardless of claimed client address", async () => {
  const email = "limited@fixture.test";
  for (let i = 1; i <= 10; i++) {
    const response = await f.control(
      "auth/login",
      "POST",
      "",
      { email, password: DEMO_PASSWORD },
      { "x-alsaf-client-ip": "192.0.2." + i },
    );
    expect(response.statusCode).toBe(401);
  }
  const response = await f.control(
    "auth/login",
    "POST",
    "",
    { email, password: DEMO_PASSWORD },
    { "x-alsaf-client-ip": "192.0.2.11" },
  );
  expect(response.json().error.code).toBe("LOGIN_RATE_LIMITED");
  expect(Number(response.headers["retry-after"])).toBeGreaterThan(0);
});

it("shares the PostgreSQL login limit across simultaneous requests to multiple instances", async () => {
  const second = await f.secondServer();
  try {
    const attempts = await Promise.all(
      Array.from({ length: 15 }, (_, i) =>
        (i % 2 ? f.app : second).inject({
          method: "POST",
          url: "/control/auth/login",
          headers: { ...f.headers, "x-alsaf-client-ip": "192.0.2." + (i + 1) },
          payload: {
            email: "shared-limit@fixture.test",
            password: DEMO_PASSWORD,
          },
        }),
      ),
    );
    expect(attempts.filter((res) => res.statusCode === 401)).toHaveLength(10);
    expect(attempts.filter((res) => res.statusCode === 429)).toHaveLength(5);
    expect(
      await f.db.loginThrottle.count({
        where: { scope: "email", attempts: 15 },
      }),
    ).toBe(1);
  } finally {
    await second.close();
  }
});
