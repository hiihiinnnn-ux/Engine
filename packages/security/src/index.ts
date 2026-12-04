import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { hash, verify, Algorithm } from "@node-rs/argon2";

export const AUTH_LIFETIME = 10 * 60;
export const SESSION_LIFETIME = 7 * 24 * 60 * 60;
export const passwordHash = (password: string) =>
  hash(password, {
    algorithm: Algorithm.Argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  });
export const passwordMatches = (password: string, digest: string) =>
  verify(digest, password);
export const opaque = () => randomBytes(32).toString("base64url");
export const fingerprint = (secret: Buffer, subject: string) =>
  createHmac("sha256", secret).update(subject).digest("base64url");

export function equal(actual: string, expected: string) {
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function issueAccess(
  sessionId: string,
  secret: Buffer,
  now = Date.now(),
) {
  const payload = sessionId + "." + (Math.floor(now / 1_000) + AUTH_LIFETIME);
  return payload + "." + fingerprint(secret, payload);
}

export function readAccess(
  token: string | undefined,
  secret: Buffer,
  now = Date.now(),
) {
  const parts = token?.match(
    /^([a-f0-9-]{36})\.(\d{10,12})\.([A-Za-z0-9_-]{43})$/,
  );
  if (!parts) return null;
  const [, id, expiration, signature] = parts;
  if (
    Number(expiration) <= Math.floor(now / 1_000) ||
    !equal(signature, fingerprint(secret, id + "." + expiration))
  )
    return null;
  return id;
}

export function issueKey(
  secret: Buffer,
  indexSecret: Buffer,
  appId: string,
  version: number,
) {
  const value = "alsaf_live_" + opaque();
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret, nonce);
  cipher.setAAD(Buffer.from(JSON.stringify([appId, version])));
  const ciphertext = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  const wrapped = [nonce, cipher.getAuthTag(), ciphertext]
    .map((part) => part.toString("base64url"))
    .join(".");
  return {
    wrapped,
    fingerprint: fingerprint(indexSecret, value),
    masked: value.slice(0, 17) + "…",
    version,
  };
}

export function revealKey(
  secret: Buffer,
  wrapped: string,
  appId: string,
  version: number,
) {
  const [nonce, tag, ciphertext] = wrapped
    .split(".")
    .map((part) => Buffer.from(part, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", secret, nonce);
  decipher.setAAD(Buffer.from(JSON.stringify([appId, version])));
  decipher.setAuthTag(tag);
  return Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]).toString("utf8");
}
