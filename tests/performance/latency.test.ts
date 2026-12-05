import { expect, it } from "vitest";
import { findKey } from "../../apps/engine/src/ledger";
import { KeyCache } from "../../apps/engine/src/key-cache";
import { fingerprint } from "../../packages/security/src/index";
import { localFixture, sample, fakeProvider } from "../support/fixture";
import { sanitizePng } from "../../apps/engine/src/media";
import { fixturePng } from "../support/media";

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

it("validates a worst-dimension PNG within the local media processing target", () => {
  const image = fixturePng({ edge: 1024 });
  const samples = Array.from({ length: 20 }, () => {
    const start = performance.now();
    expect(sanitizePng(image, 1024).dimension).toBe(1024);
    return performance.now() - start;
  });
  const metrics = stats(samples);
  process.stdout.write(
    JSON.stringify({
      scenario: "1024px PNG validation and metadata stripping",
      ...metrics,
    }) + "\n",
  );
  expect(metrics.p95_ms).toBeLessThan(500);
});

it("measures cache, database, admission, streaming and settlement with fake inference", async () => {
  const f = await localFixture();
  const key = await f.setupApp();
  const cache = new KeyCache();
  const fingerprintKey = fingerprint(f.config.KEYS_FINGERPRINT_SECRET, key);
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
      cache.invalidate(fingerprintKey);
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
    await expect.poll(() => f.db.usageRecord.count()).toBe(16);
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
        settlement_tail_ms: round(settlement),
      }) + "\n",
    );
  } finally {
    await f.close();
  }
});
