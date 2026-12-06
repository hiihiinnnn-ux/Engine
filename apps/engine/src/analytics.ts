import { Prisma } from "@prisma/client";
import { z } from "zod";
import {
  utcWindows,
  type Config,
} from "../../../packages/configuration/src/index";
import {
  appId,
  ApiError,
  parse,
  wire,
} from "../../../packages/contracts/src/index";
import { db } from "../../../packages/database/src/index";

const monthQuery = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  app: appId.optional(),
  period: z.enum(["day", "month"]).default("day"),
  scope: z.enum(["overview", "analytics"]).default("analytics"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
export const pageSize = 25;
export async function analytics(
  query: unknown,
  config: Config,
  dependenciesReady: boolean,
) {
  const filters = parse(monthQuery, query);
  const now = new Date();
  const window = utcWindows(now);
  const fallbackStart =
    filters.period === "month" && filters.scope === "analytics"
      ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1))
      : window.month;
  const start = filters.from ? new Date(filters.from) : fallbackStart;
  const end = filters.to
    ? new Date(+new Date(filters.to) + 86_400_000)
    : window.nextMonth;
  if (+start >= +end || +end - +start > 367 * 86_400_000)
    throw new ApiError(400, "INVALID_REQUEST");
  const where = { createdAt: { gte: start, lt: end }, appId: filters.app };
  const chartStart =
    filters.period === "month" && filters.scope === "overview"
      ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1))
      : start;
  const match = Prisma.sql`"createdAt" >= ${chartStart} AND "createdAt" < ${end} ${filters.app ? Prisma.sql`AND "appId" = ${filters.app}` : Prisma.empty}`;
  const [
    summary,
    failures,
    chart,
    applications,
    users,
    logs,
    active,
    budget,
    settings,
    pending,
  ] = await Promise.all([
    db.usageRecord.aggregate({
      where,
      _count: true,
      _sum: { cost: true, inputTokens: true, outputTokens: true },
      _avg: { latencyMs: true, firstTokenMs: true, gatewayMs: true },
    }),
    db.usageRecord.count({ where: { ...where, outcome: { not: "SUCCESS" } } }),
    db.$queryRaw`SELECT date_trunc(${filters.period}, "createdAt" AT TIME ZONE 'UTC')::date::text AS day, count(*) AS requests, sum(cost)::text AS cost FROM "UsageRecord" WHERE ${match} GROUP BY 1 ORDER BY 1`,
    db.usageRecord.groupBy({
      by: ["appId"],
      where,
      _count: { _all: true },
      _sum: { cost: true, inputTokens: true, outputTokens: true },
      _avg: { latencyMs: true, firstTokenMs: true },
      orderBy: [{ _sum: { cost: "desc" } }, { appId: "asc" }],
      take: 100,
    }),
    db.usageRecord.groupBy({
      by: ["appId", "userId"],
      where,
      _count: { userId: true },
      orderBy: [{ _count: { userId: "desc" } }, { userId: "asc" }],
      take: 10,
    }),
    db.usageRecord.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { requestId: "desc" }],
      skip: (filters.page - 1) * pageSize,
      take: pageSize,
    }),
    db.miniApp.count({
      where: {
        sourceStatus: "ACTIVE",
        enabled: true,
        apiKeys: { some: { status: "ACTIVE" } },
      },
    }),
    db.budgetPeriod.findUnique({ where: { start: window.month } }),
    db.engineSettings.findUnique({ where: { id: 1 } }),
    db.usageJob.count({
      where: {
        appId: filters.app,
        createdAt: where.createdAt,
        state: { in: ["PENDING", "DISPATCHED", "READY", "RESERVED"] },
      },
    }),
  ]);
  const errors = await db.usageRecord.groupBy({
    by: ["appId"],
    where: { ...where, outcome: { not: "SUCCESS" } },
    _count: true,
  });
  const errorCounts = new Map(errors.map((row) => [row.appId, row._count]));
  const appIds = [
    ...new Set([...applications, ...users, ...logs].map((row) => row.appId)),
  ];
  const names = new Map(
    (
      await db.miniApp.findMany({
        where: { id: { in: appIds } },
        select: { id: true, name: true },
      })
    ).map((app) => [app.id, app.name]),
  );
  const appName = (id: string) => names.get(id) || id;
  const limit = budget?.limit ?? config.MONTHLY_BUDGET_USD;
  const spent = budget?.spent ?? 0n;
  const reserved = budget?.reserved ?? 0n;
  const remaining = limit > spent + reserved ? limit - spent - reserved : 0n;
  return wire({
    summary,
    failures,
    chart,
    applications: applications.map((row) => ({
      ...row,
      appName: appName(row.appId),
      failures: errorCounts.get(row.appId) ?? 0,
    })),
    users: users.map((row) => ({ ...row, appName: appName(row.appId) })),
    logs: logs.map((row) => ({ ...row, appName: appName(row.appId) })),
    active,
    pending,
    budget: {
      spent,
      limit,
      reserved,
      remaining,
      utilization: Number((spent * 10_000n) / limit) / 100,
      warning: spent * 5n >= limit * 4n,
    },
    page: filters.page,
    total: summary._count,
    pageSize,
    model: config.AI_MODEL,
    paused: settings?.paused ?? false,
    ready: dependenciesReady && !settings?.paused,
  });
}
