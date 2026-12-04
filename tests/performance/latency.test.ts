import { expect, it } from "vitest";
import { findKey } from "../../apps/engine/src/ledger";
import { createRedis } from "../../apps/engine/src/redis";
import { fingerprint } from "../../packages/security/src/index";
import { localFixture, sample, fakeProvider } from "../support/fixture";

const round = (ms: number) => Math.round(ms * 100) / 100;
function stats(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  const percentile = (p: number) =>
    round(sorted[Math.ceil(p * sorted.length) - 1]);
  return {
    samples: sorted.length,
    p50_ms: percentile(0.5),
    p95_ms: percentile(0.95),
  };
}

it("measures cache, database, admission, streaming and worker with fake inference", async () => {
  const f = await localFixture();
  const key = await f.setupApp();
  const cache = createRedis(f.config.REDIS_URL);
  await cache.connect();
  const fingerprintKey =
    "key:" + fingerprint(f.config.KEYS_FINGERPRINT_SECRET, key);
  const durations = {
    db: [] as number[],
    cold: [] as number[],
    warm: [] as number[],
  };
  async function measure(to: number[], call: () => Promise<unknown>) {
    const start = performance.now();
    await call();
    to.push(performance.now() - start);
  }
  try {
    for (let i = 0; i < 32; i++) {
      await measure(durations.db, () => f.db.$queryRaw`SELECT 1`);
      await cache.del(fingerprintKey);
      await measure(durations.cold, () =>
        findKey(cache, f.config, "Bearer " + key),
      );
      await measure(durations.warm, () =>
        findKey(cache, f.config, "Bearer " + key),
      );
    }
    const start = performance.now();
    f.provider(fakeProvider());
    const responses = await Promise.all(
      Array.from({ length: 16 }, (_, i) =>
        f.infer(key, { ...sample, user_id: "load-" + i, stream: true }),
      ),
    );
    const wall = performance.now() - start;
    expect(
      responses.every(
        (response) =>
          response.statusCode === 200 && response.body.includes("[DONE]"),
      ),
    ).toBe(true);
    const settlementStart = performance.now();
    expect(await f.settle()).toBe(16);
    const settlement = performance.now() - settlementStart;
    const records = await f.db.usageRecord.findMany();
    expect(records).toHaveLength(16);
    expect(records.every((record) => record.firstTokenMs !== null)).toBe(true);
    process.stdout.write(
      JSON.stringify({
        scenario:
          "16 concurrent SSE requests, mocked provider and local services",
        sql: stats(durations.db),
        uncached_lookup: stats(durations.cold),
        cached_lookup: stats(durations.warm),
        gateway: stats(records.map((record) => record.gatewayMs!)),
        first_token: stats(records.map((record) => record.firstTokenMs!)),
        concurrent_wall_ms: round(wall),
        settlement_wall_ms: round(settlement),
      }) + "\n",
    );
  } finally {
    cache.disconnect();
    await f.close();
  }
});
