import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { randomUUID, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { z } from "zod";
import type { Role } from "@prisma/client";
import { type Config } from "../../../packages/configuration/src/index";
import {
  ApiError,
  email,
  parse,
  password,
} from "../../../packages/contracts/src/index";
import { db, transaction } from "../../../packages/database/src/index";
import {
  AUTH_LIFETIME,
  SESSION_LIFETIME,
  equal,
  fingerprint,
  issueAccess,
  opaque,
  passwordHash,
  passwordMatches,
  readAccess,
} from "../../../packages/security/src/index";
import { audit } from "./audit";
import { limitLogin } from "./login-throttle";

const loginBody = z.strictObject({
  email,
  password: z.string().min(1).max(128),
});
const changeBody = z.strictObject({
  current: z.string().min(1).max(128),
  password,
});
const access = "alsaf_access";
const refresh = "alsaf_refresh";

export function browserGuard(request: FastifyRequest, config: Config) {
  const proof = request.headers["x-alsaf-dashboard"];
  if (
    typeof proof !== "string" ||
    !equal(proof, config.DASHBOARD_PROXY_SECRET.toString("base64url"))
  )
    throw new ApiError(403, "FORBIDDEN");
  if (
    !["GET", "HEAD"].includes(request.method) &&
    (request.headers.origin !== config.DASHBOARD_URL ||
      request.headers["x-alsaf-csrf"] !== "1")
  )
    throw new ApiError(403, "CSRF_REQUIRED");
}

export async function account(
  request: FastifyRequest,
  config: Config,
  roles: Role[],
  allowTemporary = false,
) {
  const sessionId = readAccess(
    request.cookies[access],
    config.ACCESS_TOKEN_SECRET,
  );
  if (!sessionId) throw new ApiError(401, "UNAUTHENTICATED");
  const session = await db.session.findUnique({
    where: { id: sessionId },
    include: { account: true },
  });
  if (session === null) throw new ApiError(401, "UNAUTHENTICATED");
  if (session.account.status !== "ACTIVE")
    throw new ApiError(403, "ACCOUNT_DISABLED");
  if (session.revokedAt || session.expiresAt <= new Date())
    throw new ApiError(401, "UNAUTHENTICATED");
  if (!roles.includes(session.account.role))
    throw new ApiError(403, "FORBIDDEN");
  if (session.account.mustChangePassword && !allowTemporary)
    throw new ApiError(403, "PASSWORD_CHANGE_REQUIRED");
  return { sessionId, ...session.account };
}
export const both: Role[] = ["ADMIN", "DEVELOPER"];

export function authRoutes(app: FastifyInstance, config: Config) {
  const options = {
    httpOnly: true,
    secure: config.DASHBOARD_URL.startsWith("https://"),
    sameSite: "strict" as const,
    path: "/api/control",
  };
  const setCookies = (
    reply: FastifyReply,
    id: string,
    token: string,
    expiry: Date,
  ) =>
    reply
      .setCookie(access, issueAccess(id, config.ACCESS_TOKEN_SECRET), {
        ...options,
        maxAge: AUTH_LIFETIME,
      })
      .setCookie(refresh, token, {
        ...options,
        path: "/api/control/auth",
        expires: expiry,
      });
  const clear = (reply: FastifyReply) =>
    reply
      .clearCookie(access, options)
      .clearCookie(refresh, { ...options, path: "/api/control/auth" });
  const publicAccount = (user: {
    id: string;
    email: string;
    role: Role;
    mustChangePassword: boolean;
  }) => ({
    id: user.id,
    email: user.email,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
  });
  const dummy = passwordHash(randomBytes(48).toString("base64url"));

  app.post("/auth/login", async (request, reply) => {
    const input = parse(loginBody, request.body);
    const target = fingerprint(
      config.REFRESH_TOKEN_SECRET,
      "login:" + input.email,
    );
    const caller = request.headers["x-alsaf-client-ip"];
    const ip = typeof caller === "string" && isIP(caller) ? caller : request.ip;
    try {
      await limitLogin(
        fingerprint(config.REFRESH_TOKEN_SECRET, "login-ip:" + ip),
        target,
      );
    } catch (error) {
      await audit(
        db,
        request.id,
        null,
        "LOGIN_FAILED",
        target,
        error instanceof ApiError ? error.code : "SERVICE_UNAVAILABLE",
      );
      throw error;
    }
    const user = await db.account.findUnique({ where: { email: input.email } });
    const matches = await passwordMatches(
      input.password,
      user?.passwordHash ?? (await dummy),
    );
    if (!user || !matches || user.status !== "ACTIVE") {
      const code = user && matches ? "ACCOUNT_DISABLED" : "INVALID_CREDENTIALS";
      await audit(
        db,
        request.id,
        user?.id ?? null,
        "LOGIN_FAILED",
        target,
        code,
      );
      throw new ApiError(code === "ACCOUNT_DISABLED" ? 403 : 401, code);
    }
    const token = opaque();
    const expiry = new Date(Date.now() + SESSION_LIFETIME * 1_000);
    const session = await transaction(async (tx) => {
      const id = randomUUID();
      const active = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM "Account" WHERE id = ${user.id}::uuid AND status = 'ACTIVE' AND "passwordHash" = ${user.passwordHash} FOR SHARE`;
      if (!active.length) throw new ApiError(403, "ACCOUNT_DISABLED");
      await tx.session.create({
        data: {
          id,
          accountId: user.id,
          expiresAt: expiry,
          tokens: {
            create: {
              fingerprint: fingerprint(config.REFRESH_TOKEN_SECRET, token),
            },
          },
        },
      });
      await audit(tx, request.id, user.id, "LOGIN_SUCCESS");
      return id;
    });
    setCookies(reply, session, token, expiry);
    return publicAccount(user);
  });

  app.post("/auth/refresh", async (request, reply) => {
    const raw = request.cookies[refresh];
    if (!raw) throw new ApiError(401, "UNAUTHENTICATED");
    const digest = fingerprint(config.REFRESH_TOKEN_SECRET, raw);
    const replacement = opaque();
    const result = await transaction(async (tx) => {
      const found = await tx.refreshToken.findUnique({
        where: { fingerprint: digest },
      });
      if (!found) return null;
      await tx.$queryRaw`SELECT id FROM "Session" WHERE id = ${found.sessionId}::uuid FOR UPDATE`;
      const token = await tx.refreshToken.findUniqueOrThrow({
        where: { fingerprint: digest },
        include: { session: { include: { account: true } } },
      });
      const session = token.session;
      if (session.account.status !== "ACTIVE") return "disabled" as const;
      if (session.revokedAt || session.expiresAt <= new Date()) return null;
      if (token.usedAt) {
        await tx.session.update({
          where: { id: session.id },
          data: { revokedAt: new Date() },
        });
        await audit(
          tx,
          request.id,
          session.accountId,
          "REFRESH_REUSE",
          session.id,
          "REVOKED",
        );
        return null;
      }
      await tx.refreshToken.update({
        where: { fingerprint: digest },
        data: { usedAt: new Date() },
      });
      await tx.refreshToken.create({
        data: {
          fingerprint: fingerprint(config.REFRESH_TOKEN_SECRET, replacement),
          sessionId: session.id,
        },
      });
      return session;
    });
    if (result === "disabled") throw new ApiError(403, "ACCOUNT_DISABLED");
    if (!result) throw new ApiError(401, "UNAUTHENTICATED");
    setCookies(reply, result.id, replacement, result.expiresAt);
    return publicAccount(result.account);
  });

  app.post("/auth/logout", async (request, reply) => {
    const raw = request.cookies[refresh];
    const token =
      raw &&
      (await db.refreshToken.findUnique({
        where: { fingerprint: fingerprint(config.REFRESH_TOKEN_SECRET, raw) },
      }));
    const id =
      readAccess(request.cookies[access], config.ACCESS_TOKEN_SECRET) ??
      (token ? token.sessionId : null);
    if (id)
      await db.session.updateMany({
        where: { id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    clear(reply).code(204).send();
  });

  app.get("/auth/me", async (request) =>
    publicAccount(await account(request, config, both, true)),
  );
  app.post("/auth/password", async (request, reply) => {
    const user = await account(request, config, both, true);
    const input = parse(changeBody, request.body);
    if (
      input.current === input.password ||
      !(await passwordMatches(input.current, user.passwordHash))
    )
      throw new ApiError(400, "INVALID_PASSWORD_CHANGE");
    const hash = await passwordHash(input.password);
    await transaction(async (tx) => {
      const changed = await tx.account.updateMany({
        where: {
          id: user.id,
          status: "ACTIVE",
          passwordHash: user.passwordHash,
        },
        data: { passwordHash: hash, mustChangePassword: false },
      });
      if (!changed.count) throw new ApiError(403, "ACCOUNT_DISABLED");
      await tx.session.updateMany({
        where: { accountId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await audit(tx, request.id, user.id, "PASSWORD_CHANGED", user.id);
    });
    clear(reply).code(204).send();
  });
}
