import { afterAll, beforeAll, expect, it } from "vitest";
import { fakeApps, localFixture, sample } from "../support/fixture";

let f: Awaited<ReturnType<typeof localFixture>>;
let token: string;
beforeAll(async () => {
  f = await localFixture();
  token = await f.setupApp();
});
afterAll(async () => await f?.close());

it("resolves current app names for historical usage without changing IDs or totals", async () => {
  const response = await f.infer(token);
  expect(response.statusCode, response.body).toBe(200);
  await f.activate("other");
  await f.keyAction("generate", f.asAdmin, "other");
  const key = await f.keyAction("reveal", f.asAdmin, "other");
  const other = await f.infer(key.json().key, {
    ...sample,
    app_id: "other",
  });
  expect(other.statusCode, other.body).toBe(200);

  f.source({
    mini_apps: fakeApps.map((app) =>
      app.id === "sample" ? { ...app, name: "ملخصجي" } : app,
    ),
  });
  expect((await f.sync()).statusCode).toBe(200);

  for (const actor of [f.asAdmin, f.asDev]) {
    const result = await f.control("analytics", "GET", actor);
    expect(result.statusCode, result.body).toBe(200);
    const data = result.json();
    expect(data.summary._count).toBe(2);
    for (const rows of [data.applications, data.users, data.logs]) {
      expect(rows).toHaveLength(2);
      expect(rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ appId: "sample", appName: "ملخصجي" }),
          expect.objectContaining({ appId: "other", appName: "Practice" }),
        ]),
      );
    }
    const filtered = await f.control(
      "analytics?app=sample&scope=overview",
      "GET",
      actor,
    );
    expect(filtered.statusCode, filtered.body).toBe(200);
    expect(filtered.json().summary._count).toBe(1);
    for (const rows of [
      filtered.json().applications,
      filtered.json().users,
      filtered.json().logs,
    ]) {
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        appId: "sample",
        appName: "ملخصجي",
      });
    }
  }
});
