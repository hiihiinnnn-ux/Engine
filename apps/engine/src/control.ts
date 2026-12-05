import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Config } from "../../../packages/configuration/src/index";
import { utcWindows } from "../../../packages/configuration/src/index";
import {
  appId,
  appSettings,
  engineSettings,
  ApiError,
  email,
  parse,
  password,
  wire,
} from "../../../packages/contracts/src/index";
import { db, transaction } from "../../../packages/database/src/index";
import {
  issueKey,
  passwordHash,
  revealKey,
} from "../../../packages/security/src/index";
import { account, both } from "./auth";
import { audit } from "./audit";
import { analytics, pageSize } from "./analytics";
import type { KeyCache } from "./key-cache";
import { fetchAlsaf, synchronize } from "./sync";
import { syncLegacyServiceCeiling } from "./service-limits";

const idParam = z.object({ id: appId });
const uuidParam = z.object({ id: z.uuid() });
const keyAction = z.enum(["generate", "rotate", "revoke", "reveal", "copy"]);
const developerAction = z.enum(["activate", "suspend", "delete", "reset"]);
const page = z.object({
  page: z.coerce.number().int().min(1).max(1_000).default(1),
  action: z.string().max(60).optional(),
  q: z.string().max(128).optional(),
  result: z.string().max(60).optional(),
});

export function controlRoutes(
  app: FastifyInstance,
  config: Config,
  cache: KeyCache,
  dependenciesReady: () => boolean,
  recover: () => Promise<void>,
  loadApps = () => fetchAlsaf(config),
) {
  app.get("/applications", async (request) => {
    await account(request, config, both);
    const { day, nextDay } = utcWindows(new Date());
    const [apps, totals, today, lastSync] = await Promise.all([
      db.miniApp.findMany({
        orderBy: [{ name: "asc" }, { id: "asc" }],
        include: {
          settings: true,
          apiKeys: {
            select: { masked: true, status: true },
            take: 1,
            orderBy: { version: "desc" },
          },
        },
      }),
      db.usageRecord.groupBy({
        by: ["appId"],
        _sum: { cost: true, inputTokens: true, outputTokens: true },
      }),
      db.dailyAppCounter.findMany({ where: { day } }),
      db.syncRun.findFirst({
        where: { success: true },
        orderBy: { createdAt: "desc" },
      }),
    ]);
    return wire({
      apps: apps.map((item) => ({
        ...item,
        usage: totals.find((total) => total.appId === item.id)?._sum ?? null,
        today: today.find((total) => total.appId === item.id)?.count ?? 0,
      })),
      lastSync,
      nextDay,
    });
  });
  app.post("/applications/sync", async (request) => {
    const actor = await account(request, config, ["ADMIN"]);
    return synchronize(cache, loadApps, request.id, actor.id);
  });
  app.put("/applications/:id", async (request) => {
    const actor = await account(request, config, ["ADMIN"]);
    const { id } = parse(idParam, request.params);
    const { enabled, ...settings } = parse(appSettings, request.body);
    const invalidated = await transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "MiniApp" WHERE id = ${id} FOR UPDATE`;
      const item = await tx.miniApp.findUnique({
        where: { id },
        include: { settings: true },
      });
      if (!item) throw new ApiError(404, "NOT_FOUND");
      if (enabled && item.sourceStatus !== "ACTIVE")
        throw new ApiError(409, "APP_DISABLED");
      const updated = await tx.miniApp.update({
        where: { id },
        data: {
          enabled,
          settings: { upsert: { update: settings, create: settings } },
        },
        include: { settings: true },
      });
      if (
        updated.settings &&
        (!item.settings ||
          settings.dailyLimit !== item.settings.dailyLimit ||
          settings.userDailyLimit !== item.settings.userDailyLimit ||
          settings.maxOutput !== item.settings.maxOutput)
      )
        await syncLegacyServiceCeiling(
          tx,
          id,
          updated.settings,
          config,
          request.id,
          actor.id,
        );
      await audit(tx, request.id, actor.id, "APP_SETTINGS_CHANGED", id);
      if (item.enabled !== enabled)
        await audit(
          tx,
          request.id,
          actor.id,
          enabled ? "APP_REACTIVATED" : "APP_SUSPENDED",
          id,
        );
      if (enabled) return [];
      return tx.appKey.updateManyAndReturn({
        where: { appId: id, status: "ACTIVE" },
        data: { status: "SUSPENDED" },
        select: { fingerprint: true },
      });
    });
    cache.invalidate(...invalidated.map(({ fingerprint }) => fingerprint));
    return { ok: true };
  });
  app.post("/applications/:id/keys/:action", async (request) => {
    const { id, action } = parse(
      idParam.extend({ action: keyAction }),
      request.params,
    );
    const reading = action === "reveal" || action === "copy";
    const actor = await account(request, config, reading ? both : ["ADMIN"]);
    const result = await transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "MiniApp" WHERE id = ${id} FOR UPDATE`;
      const item = await tx.miniApp.findUnique({ where: { id } });
      if (!item) throw new ApiError(404, "NOT_FOUND");
      const key = await tx.appKey.findFirst({
        where: { appId: id },
        orderBy: { version: "desc" },
      });
      if (reading) {
        if (!key?.wrapped || key.status !== "ACTIVE")
          throw new ApiError(404, "KEY_UNAVAILABLE");
        const value = revealKey(
          config.KEYS_ENCRYPTION_SECRET,
          key.wrapped,
          id,
          key.version,
        );
        await audit(
          tx,
          request.id,
          actor.id,
          "KEY_" + action.toUpperCase(),
          id,
        );
        return { response: { key: value } };
      }
      if (action === "generate" && key && key.status !== "REVOKED")
        throw new ApiError(409, "KEY_EXISTS");
      if (
        (action === "rotate" || action === "revoke") &&
        (!key || key.status === "REVOKED")
      )
        throw new ApiError(404, "KEY_UNAVAILABLE");
      if (action !== "revoke" && item.sourceStatus !== "ACTIVE")
        throw new ApiError(409, "APP_DISABLED");
      if (key && key.status !== "REVOKED")
        await tx.appKey.update({
          where: { id: key.id },
          data: { status: "REVOKED", wrapped: null },
        });
      const replacement =
        action === "revoke"
          ? null
          : await tx.appKey.create({
              data: {
                appId: id,
                ...issueKey(
                  config.KEYS_ENCRYPTION_SECRET,
                  config.KEYS_FINGERPRINT_SECRET,
                  id,
                  (key?.version ?? 0) + 1,
                ),
              },
              select: { masked: true, version: true },
            });
      await audit(tx, request.id, actor.id, "KEY_" + action.toUpperCase(), id);
      return { response: { replacement }, invalidate: key?.fingerprint };
    });
    if (result.invalidate) cache.invalidate(result.invalidate);
    return result.response;
  });
  app.get("/analytics", async (request) => {
    await account(request, config, both);
    await recover();
    return analytics(request.query, config, dependenciesReady());
  });
  app.get("/developers", async (request) => {
    const actor = await account(request, config, ["ADMIN"]);
    const filters = parse(page, request.query);
    const where = {
      email: filters.q ? { contains: filters.q } : undefined,
    };
    const [rows, total, founder] = await Promise.all([
      db.account.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (filters.page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          email: true,
          role: true,
          status: true,
          createdAt: true,
          mustChangePassword: true,
        },
      }),
      db.account.count({ where }),
      db.account.findFirst({
        where: { role: "ADMIN" },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
      }),
    ]);
    const canManageAdmins = founder?.id === actor.id;
    return {
      rows: rows.map((row) => ({
        ...row,
        manageable:
          row.id !== actor.id &&
          row.id !== founder?.id &&
          (row.role === "DEVELOPER" || canManageAdmins),
      })),
      canManageAdmins,
      total,
      page: filters.page,
      pageSize,
    };
  });
  app.post("/developers", async (request, reply) => {
    const actor = await account(request, config, ["ADMIN"]);
    const input = parse(
      z.strictObject({
        email,
        password,
        role: z.enum(["ADMIN", "DEVELOPER"]).default("DEVELOPER"),
      }),
      request.body,
    );
    const hash = await passwordHash(input.password);
    await transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(653114903)`;
      const founder = await tx.account.findFirst({
        where: { role: "ADMIN" },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
      });
      const current = await tx.account.findUnique({
        where: { id: actor.id },
        select: { role: true, status: true },
      });
      if (current?.role !== "ADMIN" || current.status !== "ACTIVE")
        throw new ApiError(403, "FORBIDDEN");
      const canManageAdmins = founder?.id === actor.id;
      if (input.role === "ADMIN" && !canManageAdmins)
        throw new ApiError(403, "FORBIDDEN");
      const existing = await tx.account.findUnique({
        where: { email: input.email },
      });
      const role = input.role;
      if (existing) {
        if (existing.status !== "DELETED")
          throw new ApiError(409, "ALREADY_EXISTS");
        if (
          existing.id === founder?.id ||
          (existing.role === "ADMIN" && !canManageAdmins)
        )
          throw new ApiError(403, "FORBIDDEN");
        if (existing.role !== role)
          throw new ApiError(409, "ACCOUNT_ROLE_MISMATCH");
        await tx.account.update({
          where: { id: existing.id },
          data: {
            status: "ACTIVE",
            passwordHash: hash,
            mustChangePassword: true,
          },
        });
        await tx.session.updateMany({
          where: { accountId: existing.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await audit(tx, request.id, actor.id, role + "_RESTORED", existing.id);
      } else {
        const user = await tx.account.create({
          data: {
            email: input.email,
            passwordHash: hash,
            role,
            mustChangePassword: true,
          },
        });
        await audit(tx, request.id, actor.id, role + "_CREATED", user.id);
      }
    });
    reply.code(201).send({ ok: true });
  });
  app.post("/developers/:id/:action", async (request) => {
    const actor = await account(request, config, ["ADMIN"]);
    const { id, action } = parse(
      uuidParam.extend({ action: developerAction }),
      request.params,
    );
    if (id === actor.id) throw new ApiError(403, "FORBIDDEN");
    const input =
      action === "reset"
        ? parse(z.strictObject({ password }), request.body)
        : null;
    const hash = input ? await passwordHash(input.password) : undefined;
    const status = {
      activate: "ACTIVE",
      suspend: "SUSPENDED",
      delete: "DELETED",
      reset: undefined,
    } as const;
    await transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(653114903)`;
      const founder = await tx.account.findFirst({
        where: { role: "ADMIN" },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
      });
      const current = await tx.account.findUnique({
        where: { id: actor.id },
        select: { role: true, status: true },
      });
      if (current?.role !== "ADMIN" || current.status !== "ACTIVE")
        throw new ApiError(403, "FORBIDDEN");
      const target = await tx.account.findUnique({ where: { id } });
      if (!target || target.status === "DELETED")
        throw new ApiError(404, "NOT_FOUND");
      if (
        id === founder?.id ||
        (target.role === "ADMIN" && actor.id !== founder?.id)
      )
        throw new ApiError(403, "FORBIDDEN");
      if (
        target.role === "ADMIN" &&
        target.status === "ACTIVE" &&
        (action === "suspend" || action === "delete") &&
        (await tx.account.count({
          where: { role: "ADMIN", status: "ACTIVE" },
        })) <= 1
      )
        throw new ApiError(403, "FORBIDDEN");
      await tx.account.update({
        where: { id },
        data: {
          status: status[action],
          passwordHash: hash,
          mustChangePassword: hash ? true : undefined,
        },
      });
      if (action !== "activate")
        await tx.session.updateMany({
          where: { accountId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      await audit(
        tx,
        request.id,
        actor.id,
        target.role + "_" + action.toUpperCase(),
        id,
      );
    });
    return { ok: true };
  });
  app.get("/audit", async (request) => {
    await account(request, config, ["ADMIN"]);
    const filters = parse(page, request.query);
    const where = {
      action: filters.action,
      result: filters.result,
      OR: filters.q
        ? [
            { action: { contains: filters.q, mode: "insensitive" as const } },
            { target: { contains: filters.q, mode: "insensitive" as const } },
            {
              actor: {
                email: { contains: filters.q, mode: "insensitive" as const },
              },
            },
          ]
        : undefined,
    };
    const [rows, total] = await Promise.all([
      db.auditLog.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: pageSize,
        skip: (filters.page - 1) * pageSize,
        include: { actor: { select: { email: true } } },
      }),
      db.auditLog.count({ where }),
    ]);
    return { rows, total, page: filters.page, pageSize };
  });
  app.get("/settings", async (request) => {
    const actor = await account(request, config, both);
    const [settings, sync] = await Promise.all([
      db.engineSettings.findUnique({ where: { id: 1 } }),
      db.syncRun.findFirst({
        where: { success: true },
        orderBy: { createdAt: "desc" },
      }),
    ]);
    return {
      provider: "OpenRouter",
      model: config.AI_MODEL,
      monthlyBudget: "8",
      lastSync: sync?.createdAt ?? null,
      ready: dependenciesReady() && !settings?.paused,
      paused: settings?.paused ?? false,
      instructions:
        actor.role === "ADMIN" ? (settings?.instructions ?? "") : undefined,
    };
  });
  app.put("/settings", async (request) => {
    const actor = await account(request, config, ["ADMIN"]);
    const settings = parse(engineSettings, request.body);
    await transaction(async (tx) => {
      await tx.engineSettings.upsert({
        where: { id: 1 },
        create: settings,
        update: settings,
      });
      await audit(tx, request.id, actor.id, "ENGINE_SETTINGS_CHANGED");
    });
    return { ok: true };
  });
}
