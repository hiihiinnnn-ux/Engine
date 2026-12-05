import { describe, expect, it } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { chat, sourceApps } from "../../packages/contracts/src/index";
import {
  DOLLAR,
  configuration,
  money,
  utcWindows,
} from "../../packages/configuration/src/index";
import {
  equal,
  issueAccess,
  issueKey,
  fingerprint,
  passwordHash,
  passwordMatches,
  readAccess,
  revealKey,
} from "../../packages/security/src/index";
import { compose } from "../../apps/engine/src/ledger";
import {
  openRouter,
  packet,
  sse,
  verifyKeyBudget,
} from "../../packages/ai-provider/src/index";
import { fakeApps, sample } from "../support/fixture";

describe("project security", () => {
  it("hashes passwords with independently salted Argon2id", async () => {
    const a = await passwordHash("a fixture password for argon");
    const b = await passwordHash("a fixture password for argon");
    expect(a).toMatch(/^\$argon2id\$/);
    expect(a).not.toBe(b);
    expect(await passwordMatches("a fixture password for argon", a)).toBe(true);
    expect(await passwordMatches("different", a)).toBe(false);
  });
  it("expires signed access sessions and rejects modified signatures", () => {
    const secret = randomBytes(32);
    const sid = randomUUID();
    const time = Date.UTC(2026, 1, 4);
    const token = issueAccess(sid, secret, time);
    expect(readAccess(token, secret, time)).toBe(sid);
    expect(readAccess(token, secret, time + 600000)).toBeNull();
    expect(
      readAccess(
        token.slice(0, -1) + (token.endsWith("a") ? "b" : "a"),
        secret,
        time,
      ),
    ).toBeNull();
  });
  it("encrypts 256-bit random app keys with independent authentication and lookup", () => {
    const key = randomBytes(32);
    const index = randomBytes(32);
    const first = issueKey(key, index, "app", 1);
    const second = issueKey(key, index, "app", 2);
    const value = revealKey(key, first.wrapped, "app", 1);
    expect(
      Buffer.from(value.replace("alsaf_live_", ""), "base64url"),
    ).toHaveLength(32);
    expect(equal(fingerprint(index, value), first.fingerprint)).toBe(true);
    expect(first.wrapped.split(".")[0]).not.toBe(second.wrapped.split(".")[0]);
    expect(first.wrapped).not.toContain(value);
    expect(() => revealKey(key, first.wrapped, "other", 1)).toThrow();
    expect(() => revealKey(key, first.wrapped, "app", 2)).toThrow();
  });
  it("rejects privileged chat fields", () => {
    expect(
      chat.safeParse({
        ...sample,
        messages: [{ role: "system", content: "fixture" }],
      }).success,
    ).toBe(false);
    expect(chat.safeParse({ ...sample, model: "arbitrary" }).success).toBe(
      false,
    );
    expect(chat.safeParse({ ...sample, provider: {} }).success).toBe(false);
    expect(chat.safeParse(sample).success).toBe(true);
  });
  it("composes global instructions before app instructions and clamps requested output", () => {
    const input = {
      messages: [
        { role: "user" as const, content: sample.messages[0].content },
      ],
      max_tokens: 4000,
    };
    expect(compose(input, "global", "specific", 128)).toEqual({
      messages: [
        { role: "system", content: "global\n\nspecific" },
        ...input.messages,
      ],
      maxTokens: 128,
    });
  });
  it("bounds and validates the complete upstream fixture", () => {
    expect(sourceApps.safeParse({ mini_apps: fakeApps }).success).toBe(true);
    expect(sourceApps.safeParse(fakeApps).success).toBe(false);
    expect(
      sourceApps.safeParse({ mini_apps: [fakeApps[0], fakeApps[0]] }).success,
    ).toBe(false);
    expect(
      sourceApps.safeParse({
        mini_apps: [{ ...fakeApps[0], logo_url: "data:text/plain,no" }],
      }).success,
    ).toBe(false);
  });
  it("uses UTC billing boundaries and integer monetary units", () => {
    const window = utcWindows(new Date("2026-12-31T23:59:59.999Z"));
    expect(window.month.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(window.nextMonth.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(money("8")).toBe(8n * DOLLAR);
    expect(money(6.5e-8)).toBe(65_000n);
    expect(money("0.000000000000001")).toBe(1n);
  });
  it("decodes multibyte SSE split across transport chunks and discards comments", async () => {
    const bytes = new TextEncoder().encode(
      ": keepalive\r\n\r\ndata: مرحباً\r\n\r\ndata: [DONE]\n\n",
    );
    async function* chunks() {
      for (const item of bytes) yield Uint8Array.of(item);
    }
    const actual: string[] = [];
    for await (const value of sse(chunks())) actual.push(value);
    expect(actual).toEqual(["مرحباً", "[DONE]"]);
  });
  it("takes provider-reported cost and does not substitute zero for missing billing", () => {
    expect(
      packet({
        usage: { prompt_tokens: 4, completion_tokens: 3, cost: 0.0000025 },
      }).usage,
    ).toEqual({
      inputTokens: 4,
      outputTokens: 3,
      cost: 2_500_000n,
    });
    expect(
      packet({ usage: { prompt_tokens: 4, completion_tokens: 3 } }).usage,
    ).toEqual({ inputTokens: 4, outputTokens: 3, cost: undefined });
  });
});

it("requires a capped monthly OpenRouter key with room for the reservation", () => {
  const key = {
    limit: 8,
    limit_remaining: 0.1,
    limit_reset: "monthly",
    include_byok_in_limit: true,
    byok_usage_monthly: 0,
  };
  expect(() => verifyKeyBudget({ data: key }, money("0.05"))).not.toThrow();
  for (const invalid of [
    { ...key, limit: 8.01 },
    { ...key, limit: null },
    { ...key, limit_reset: "weekly" },
    { ...key, include_byok_in_limit: false },
    { ...key, byok_usage_monthly: 0.01 },
    { ...key, is_management_key: true },
  ])
    expect(() => verifyKeyBudget({ data: invalid }, 1n)).toThrow(
      "SERVICE_UNAVAILABLE",
    );
  expect(() => verifyKeyBudget({ data: key }, money("0.2"))).toThrow(
    "MONTHLY_BUDGET_EXCEEDED",
  );
});

it("keeps OpenRouter disabled when an API key is present without explicit opt-in", async () => {
  const secrets = Object.fromEntries(
    [
      "KEYS_ENCRYPTION_SECRET",
      "KEYS_FINGERPRINT_SECRET",
      "ACCESS_TOKEN_SECRET",
      "REFRESH_TOKEN_SECRET",
      "DASHBOARD_PROXY_SECRET",
    ].map((key) => [key, randomBytes(32).toString("base64url")]),
  );
  const provider = openRouter(
    configuration({
      ...secrets,
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://fixture/fixture",
      OPENROUTER_API_KEY: "fixture",
    }),
  );
  try {
    expect(provider.ready()).toBe(false);
    await expect(
      provider.complete([], 1, false, new AbortController().signal, 1n).next(),
    ).rejects.toThrow("SERVICE_UNAVAILABLE");
  } finally {
    await provider.close();
  }
});
