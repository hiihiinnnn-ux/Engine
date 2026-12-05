import { z } from "zod";

export const MODEL = "qwen/qwen3.5-flash-02-23";
export const DOLLAR = 1_000_000_000_000n;
export function money(value: unknown): bigint {
  if (typeof value !== "string" && typeof value !== "number")
    throw new Error("Invalid money");
  const match = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(value));
  if (!match) throw new Error("Invalid money");
  const [, whole, fraction = "", exponent = "0"] = match;
  const scale = 12 - fraction.length + Number(exponent);
  if (!Number.isSafeInteger(scale) || Math.abs(scale) > 50)
    throw new Error("Invalid money");
  const units = BigInt(whole + fraction);
  if (scale >= 0) return units * 10n ** BigInt(scale);
  const divisor = 10n ** BigInt(-scale);
  return (units + divisor - 1n) / divisor;
}
const integer = (fallback: number, min: number, max: number) =>
  z.coerce.number().int().min(min).max(max).default(fallback);
const secrets = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/)
  .transform((value) => Buffer.from(value, "base64url"));
const origin = z
  .url({ protocol: /^https?$/ })
  .transform((s) => new URL(s).origin);
const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  APP_ENVIRONMENT: z
    .enum(["development", "test", "staging", "production"])
    .default("development"),
  PORT: integer(4100, 1, 65535),
  HOST: z.enum(["127.0.0.1", "0.0.0.0"]).default("127.0.0.1"),
  DATABASE_URL: z.string().min(1),
  DIRECT_DATABASE_URL: z.string().min(1).optional(),
  OPENROUTER_API_KEY: z.string().min(1).optional(),
  OPENROUTER_ALLOW_BILLABLE_INFERENCE: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  AI_MODEL: z.literal(MODEL).default(MODEL),
  ALSAF_VERIFIED_IMAGE_INPUT: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  ALSAF_DOCUMENT_INPUT: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  OPENROUTER_ZDR: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  MONTHLY_BUDGET_USD: z.literal("8").default("8").transform(money),
  MAX_INPUT_BYTES: integer(16_384, 256, 65_536),
  MAX_OUTPUT_TOKENS: integer(2_048, 1, 8_192),
  MAX_CONCURRENT_REQUESTS: integer(32, 1, 1_000),
  PROVIDER_TIMEOUT_MS: integer(45_000, 1_000, 120_000),
  PROMPT_PRICE_CEILING_USD: z.string().default("0.000000065").transform(money),
  OUTPUT_PRICE_CEILING_USD: z.string().default("0.00000026").transform(money),
  ALSAF_API_BASE_URL: z
    .literal("https://api.alsafapp.com")
    .default("https://api.alsafapp.com"),
  ALSAF_ENGINE_SECRET: z.string().min(1).optional(),
  KEYS_ENCRYPTION_SECRET: secrets,
  KEYS_FINGERPRINT_SECRET: secrets,
  ACCESS_TOKEN_SECRET: secrets,
  REFRESH_TOKEN_SECRET: secrets,
  DASHBOARD_PROXY_SECRET: secrets,
  DASHBOARD_URL: origin.default("http://localhost:3000"),
  ENGINE_PUBLIC_URL: origin.default("http://127.0.0.1:4100"),
  ALLOWED_ORIGINS: z
    .string()
    .default("")
    .transform((raw) =>
      raw
        .split(",")
        .filter(Boolean)
        .map((s) => origin.parse(s.trim())),
    ),
  TRUST_PROXY_HOPS: integer(0, 0, 2),
});
export function configuration(
  env: Record<string, string | undefined> = process.env,
) {
  const parsed = schema.safeParse(
    Object.fromEntries(Object.entries(env).filter(([, v]) => v !== "")),
  );
  if (!parsed.success)
    throw new Error(
      "Invalid environment variables: " +
        parsed.error.issues.map((issue) => issue.path.join(".")).join(", "),
    );
  const config = parsed.data;
  const allSecrets = [
    config.KEYS_ENCRYPTION_SECRET,
    config.KEYS_FINGERPRINT_SECRET,
    config.ACCESS_TOKEN_SECRET,
    config.REFRESH_TOKEN_SECRET,
    config.DASHBOARD_PROXY_SECRET,
  ];
  if (
    new Set(allSecrets.map((secret) => secret.toString("hex"))).size !==
    allSecrets.length
  )
    throw new Error("Project secrets must be distinct");
  if (
    config.PROMPT_PRICE_CEILING_USD <= 0n ||
    config.OUTPUT_PRICE_CEILING_USD <= 0n ||
    config.PROMPT_PRICE_CEILING_USD > DOLLAR ||
    config.OUTPUT_PRICE_CEILING_USD > DOLLAR
  )
    throw new Error("Provider price ceilings must be positive and in range");
  if (
    config.APP_ENVIRONMENT === "production" &&
    (!config.DASHBOARD_URL.startsWith("https://") ||
      !config.ENGINE_PUBLIC_URL.startsWith("https://"))
  )
    throw new Error("Production requires HTTPS origins");
  return config;
}
export type Config = ReturnType<typeof configuration>;
export function utcWindows(now: Date) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  return {
    day: new Date(Date.UTC(year, month, day)),
    month: new Date(Date.UTC(year, month, 1)),
    nextDay: new Date(Date.UTC(year, month, day + 1)),
    nextMonth: new Date(Date.UTC(year, month + 1, 1)),
  };
}
