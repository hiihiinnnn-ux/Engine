import type { Config } from "../../../packages/configuration/src/index";
import { ApiError, sourceApps } from "../../../packages/contracts/src/index";
import { transaction } from "../../../packages/database/src/index";
import { audit } from "./audit";
import { authCacheKey } from "./ledger";
import type { Cache } from "./redis";

export async function fetchAlsaf(config: Config) {
  if (!config.ALSAF_ENGINE_SECRET) throw new ApiError(503, "SYNC_UNAVAILABLE");
  const response = await fetch(
    config.ALSAF_API_BASE_URL + "/api/v1/engine/mini-apps",
    {
      headers: {
        authorization: "Bearer " + config.ALSAF_ENGINE_SECRET,
        accept: "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(6_000),
      cache: "no-store",
    },
  );
  if (!response.ok || !response.body)
    throw new ApiError(502, "SYNC_UPSTREAM_ERROR");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 4_000_000) throw new ApiError(502, "SYNC_INVALID_RESPONSE");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new ApiError(502, "SYNC_INVALID_RESPONSE");
  }
}

export async function synchronize(
  cache: Cache,
  load: () => Promise<unknown>,
  requestId: string,
  actorId: string,
) {
  try {
    const result = await transaction(async (tx) => {
      const [lock] = await tx.$queryRaw<
        { locked: boolean }[]
      >`SELECT pg_try_advisory_xact_lock(643114903) AS locked`;
      if (!lock.locked) throw new ApiError(409, "SYNC_IN_PROGRESS");
      const parsed = sourceApps.safeParse(await load());
      if (!parsed.success) throw new ApiError(502, "SYNC_INVALID_RESPONSE");
      const incoming = new Map(parsed.data.map((app) => [app.id, app]));
      await tx.$queryRaw`SELECT id FROM "MiniApp" ORDER BY id FOR UPDATE`;
      const existing = await tx.miniApp.findMany();
      const known = new Set(existing.map((app) => app.id));
      const counters = { added: 0, updated: 0, disabled: 0 };
      const suspend: string[] = [];
      for (const app of existing) {
        const source = incoming.get(app.id);
        if (!source && app.sourceStatus === "MISSING") continue;
        const status = source
          ? source.status === "active"
            ? "ACTIVE"
            : "STOPPED"
          : "MISSING";
        if (status !== "ACTIVE") {
          if (app.enabled || app.sourceStatus === "ACTIVE") counters.disabled++;
          suspend.push(app.id);
        }
        if (
          source &&
          (source.name !== app.name ||
            source.description !== app.description ||
            source.logoUrl !== app.logoUrl ||
            status !== app.sourceStatus ||
            +new Date(source.updatedAt) !== +app.sourceUpdatedAt)
        ) {
          counters.updated++;
          await tx.miniApp.update({
            where: { id: app.id },
            data: {
              name: source.name,
              description: source.description,
              logoUrl: source.logoUrl,
              sourceUpdatedAt: new Date(source.updatedAt),
              sourceStatus: status,
              enabled: status === "ACTIVE" && app.enabled,
            },
          });
        } else if (status !== "ACTIVE") {
          await tx.miniApp.update({
            where: { id: app.id },
            data: { sourceStatus: status, enabled: false },
          });
        }
      }
      for (const source of incoming.values()) {
        if (known.has(source.id)) continue;
        await tx.miniApp.create({
          data: {
            id: source.id,
            name: source.name,
            description: source.description,
            logoUrl: source.logoUrl,
            sourceStatus: source.status === "active" ? "ACTIVE" : "STOPPED",
            sourceUpdatedAt: new Date(source.updatedAt),
            settings: { create: {} },
          },
        });
        counters.added++;
      }
      const changed = await tx.appKey.updateManyAndReturn({
        where: { appId: { in: suspend }, status: "ACTIVE" },
        data: { status: "SUSPENDED" },
        select: { fingerprint: true },
      });
      const run = await tx.syncRun.create({
        data: { id: requestId, success: true, ...counters },
      });
      await audit(tx, requestId, actorId, "SYNC_SUCCESS", run.id);
      return {
        run,
        keys: changed.map(({ fingerprint }) => authCacheKey(fingerprint)),
      };
    });
    if (result.keys.length)
      await cache.del(...result.keys).catch(() => undefined);
    return result.run;
  } catch (error) {
    const reason =
      error instanceof ApiError
        ? error
        : new ApiError(502, "SYNC_UPSTREAM_ERROR");
    await transaction(async (tx) => {
      await tx.syncRun.create({ data: { id: requestId, success: false } });
      await audit(
        tx,
        requestId,
        actorId,
        "SYNC_FAILED",
        requestId,
        reason.code,
      );
    });
    throw reason;
  }
}
