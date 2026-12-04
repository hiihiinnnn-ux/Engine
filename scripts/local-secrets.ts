import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const test = process.env.TEST_DATABASE_URL && process.env.TEST_REDIS_URL;
const target = test ? ".env.test" : ".env";
if (existsSync(target)) {
  console.error("Environment file already exists.");
  process.exit(1);
}
const variableNames = [
  "KEYS_ENCRYPTION_SECRET",
  "KEYS_FINGERPRINT_SECRET",
  "ACCESS_TOKEN_SECRET",
  "REFRESH_TOKEN_SECRET",
  "DASHBOARD_PROXY_SECRET",
];
const lines = variableNames.map(
  (name) => name + "=" + randomBytes(32).toString("base64url"),
);
if (test) {
  lines.push(
    "TEST_DATABASE_URL=" + process.env.TEST_DATABASE_URL,
    "TEST_REDIS_URL=" + process.env.TEST_REDIS_URL,
    "DATABASE_URL=" + process.env.TEST_DATABASE_URL,
    "DIRECT_DATABASE_URL=" + process.env.TEST_DATABASE_URL,
    "REDIS_URL=" + process.env.TEST_REDIS_URL,
  );
} else if (process.argv[2]) {
  const spec = readFileSync(process.argv[2], "utf8");
  const value = /^ALSAF_ENGINE_SECRET=([^\r\n]+)$/m.exec(spec)?.[1].trim();
  if (!value || !/^[a-zA-Z0-9_.-]{16,512}$/.test(value))
    throw new Error(
      "The provisioned Alsaf credential could not be read securely",
    );
  lines.push("ALSAF_ENGINE_SECRET=" + value);
}
writeFileSync(target, lines.join("\n") + "\n", { mode: 0o600, flag: "wx" });
console.log(
  "Generated environment file. Secret values were omitted from output.",
);
