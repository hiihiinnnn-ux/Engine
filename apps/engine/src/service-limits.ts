import type {
  Account,
  AppServicePolicy,
  MiniApp,
  AppSettings,
  Prisma,
} from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  utcWindows,
  type Config,
} from "../../../packages/configuration/src/index";
import { ApiError, appId, parse } from "../../../packages/contracts/src/index";
import {
  fitsPolicy,
  intersectPolicies,
  limitNames,
  policySchema,
  profileSchema,
} from "../../../packages/contracts/src/service-limits";
import { db, transaction, type Tx } from "../../../packages/database/src/index";
import { account, both } from "./auth";
import {
  appSpend,
  cent,
  policyState,
  recommendPolicy,
  supportedFormats,
} from "./service-policy";

const route = "/service-limits/:id";
const target = z.object({ id: appId });
const revision = z.number().int().min(0).max(2_147_483_646);
const change = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("save"), revision, policy: policySchema }),
  z.strictObject({ action: z.literal("reset"), revision }),
  z.strictObject({ action: z.literal("recommend"), revision }),
]);
const approved = { ceiling: policySchema, defaults: policySchema };
const adminChange = z.strictObject({
  revision,
  profile: profileSchema,
  ...approved,
});
const approvalRequest = z.strictObject({ revision, policy: policySchema });
const decision = z.discriminatedUnion("decision", [
  z.strictObject({ decision: z.literal("reject"), revision }),
  z.strictObject({ decision: z.literal("approve"), revision, ...approved }),
]);
const accounts = z
  .array(z.uuid())
  .max(100)
  .refine((ids) => new Set(ids).size === ids.length);
const membership = z.strictObject({
  accountIds: accounts,
  expectedAccountIds: accounts,
});
type App = MiniApp & {
  settings: AppSettings | null;
  servicePolicy: AppServicePolicy | null;
};

async function scopedApp(tx: Tx, id: string, actor: Account, write = false) {
  if (write)
    await tx.$queryRaw`SELECT id FROM "MiniApp" WHERE id = ${id} FOR UPDATE`;
  else await tx.$queryRaw`SELECT id FROM "MiniApp" WHERE id = ${id} FOR SHARE`;
  const app = await tx.miniApp.findFirst({
    where: {
      id,
      ...(actor.role === "DEVELOPER" && {
        serviceMembers: {
          some: {
            accountId: actor.id,
            account: { status: "ACTIVE", role: "DEVELOPER" },
          },
        },
      }),
    },
    include: { settings: true, servicePolicy: true },
  });
  if (!app) throw new ApiError(404, "NOT_FOUND");
  return app;
}

async function metrics(tx: Tx, id: string) {
  const ago = new Date(Date.now() - 14 * 86_400_000);
  const [counts, [media]] = await Promise.all([
    tx.dailyAppCounter.aggregate({
      where: { appId: id, day: { gte: ago } },
      _max: { count: true },
    }),
    tx.$queryRaw<{ peak: number }[]>`
      SELECT COALESCE(MAX(day_total), 0)::int AS peak FROM (
        SELECT COUNT(*) AS day_total FROM "UsageJob"
        WHERE "appId" = ${id} AND "createdAt" >= ${ago} AND "modality" <> 'TEXT'
        GROUP BY DATE("createdAt" AT TIME ZONE 'UTC')
      ) AS days
    `,
  ]);
  return { recentAppPeak: counts._max.count ?? 0, recentMediaPeak: media.peak };
}

type State = ReturnType<typeof policyState>;
function assertRevision(state: State, expected: number) {
  if (state.revision !== expected) throw new ApiError(409, "POLICY_CONFLICT");
}

function validateApproved(
  host: State["host"],
  ceiling: State["ceiling"],
  defaults: State["defaults"],
) {
  if (!fitsPolicy(ceiling, host) || !fitsPolicy(defaults, ceiling))
    throw new ApiError(400, "POLICY_OUTSIDE_HARD_CAP");
}

async function savePolicy(
  tx: Tx,
  appId: string,
  previous: State,
  next: Pick<State, "ceiling" | "defaults" | "selected" | "profile">,
  reviewed?: string,
) {
  const data = { ...next, revision: previous.revision + 1 };
  await tx.appServicePolicy.upsert({
    where: { appId },
    create: { appId, ...data },
    update: data,
  });
  await tx.servicePolicyRequest.updateMany({
    where: {
      appId,
      status: "PENDING",
      ...(reviewed && { id: { not: reviewed } }),
    },
    data: { status: "SUPERSEDED", decidedAt: new Date() },
  });
  return data;
}

async function logPolicy(
  tx: Tx,
  requestId: string,
  actorId: string,
  id: string,
  action: string,
  metadata: Prisma.InputJsonObject,
) {
  await tx.auditLog.create({
    data: {
      requestId,
      actorId,
      target: id,
      action,
      result: "SUCCESS",
      metadata,
    },
  });
}

function snapshot(state: State) {
  const { ceiling, defaults, selected, profile, revision } = state;
  return { ceiling, defaults, selected, profile, revision };
}

export async function syncLegacyServiceCeiling(
  tx: Tx,
  id: string,
  settings: AppSettings,
  config: Config,
  requestId: string,
  actorId: string,
) {
  const servicePolicy = await tx.appServicePolicy.findUnique({
    where: { appId: id },
  });
  if (!servicePolicy) return;
  const state = policyState(config, settings, servicePolicy, false);
  const limits = {
    ...state.ceiling.limits,
    dailyApp: settings.dailyLimit,
    dailyUser: Math.min(settings.dailyLimit, settings.userDailyLimit),
    outputTokens: Math.min(state.host.limits.outputTokens, settings.maxOutput),
  };
  const ceiling = { ...state.ceiling, limits };
  if (JSON.stringify(limits) === JSON.stringify(state.ceiling.limits)) return;
  const next = await savePolicy(tx, id, state, {
    ...snapshot(state),
    ceiling,
    defaults: intersectPolicies(state.defaults, ceiling),
    selected: intersectPolicies(state.selected, ceiling),
  });
  await logPolicy(tx, requestId, actorId, id, "SERVICE_POLICY_CEILING", {
    old: snapshot(state),
    new: next,
    source: "applications",
  });
}

async function mirrorCeiling(
  tx: Tx,
  id: string,
  limits: State["ceiling"]["limits"],
) {
  await tx.appSettings.updateMany({
    where: { appId: id },
    data: {
      dailyLimit: limits.dailyApp,
      userDailyLimit: limits.dailyUser,
      maxOutput: limits.outputTokens,
    },
  });
}

export function serviceLimitRoutes(
  server: FastifyInstance,
  config: Config,
  ready: () => boolean,
) {
  const stateFor = (app: App, operational = ready()) =>
    policyState(config, app.settings, app.servicePolicy, operational);
  const operational = async (tx: Tx) =>
    ready() &&
    !(
      await tx.engineSettings.findUnique({
        where: { id: 1 },
        select: { paused: true },
      })
    )?.paused;
  server.get("/service-limits", async (request) => {
    const actor = await account(request, config, both);
    const admin = actor.role === "ADMIN";
    const [apps, developers] = await Promise.all([
      db.miniApp.findMany({
        where: admin
          ? {}
          : { serviceMembers: { some: { accountId: actor.id } } },
        select: { id: true, name: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      }),
      admin
        ? db.account.findMany({
            where: { role: "DEVELOPER", status: "ACTIVE" },
            select: { id: true, email: true },
            orderBy: { email: "asc" },
          })
        : [],
    ]);
    return { apps, developers, admin };
  });

  server.get(route, async (request) => {
    const actor = await account(request, config, both);
    const { id } = parse(target, request.params);
    return transaction(async (tx) => {
      const app = await scopedApp(tx, id, actor);
      const state = stateFor(app, await operational(tx));
      const { month } = utcWindows(new Date());
      const admin = actor.role === "ADMIN";
      const [activity, requests, memberships, period, consumed] =
        await Promise.all([
          metrics(tx, id),
          tx.servicePolicyRequest.findMany({
            where: { appId: id, ...(admin ? {} : { requesterId: actor.id }) },
            select: {
              id: true,
              requested: true,
              status: true,
              createdAt: true,
              decidedAt: true,
            },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 20,
          }),
          admin
            ? tx.appDeveloper.findMany({
                where: { appId: id },
                select: { accountId: true },
              })
            : [],
          tx.budgetPeriod.findUnique({ where: { start: month } }),
          appSpend(tx, id, month),
        ]);
      const shared =
        (period?.limit ?? config.MONTHLY_BUDGET_USD) -
        (period?.spent ?? 0n) -
        (period?.reserved ?? 0n);
      const perApp =
        BigInt(state.effective.limits.monthlyCents) * cent - consumed;
      const remaining = perApp < shared ? perApp : shared;
      return {
        id,
        name: app.name,
        appEnabled: app.enabled && app.sourceStatus === "ACTIVE",
        ...state,
        activity,
        recommendation: recommendPolicy(state.profile, state, activity),
        requests,
        memberIds: memberships.map((row) => row.accountId),
        formats: supportedFormats,
        remainingUsd: Number(remaining > 0n ? remaining : 0n) / 1e12,
      };
    });
  });

  server.put(route, async (request) => {
    const actor = await account(request, config, both);
    const { id } = parse(target, request.params);
    const update = parse(change, request.body);
    return transaction(async (tx) => {
      const app = await scopedApp(tx, id, actor, true);
      const state = stateFor(
        app,
        update.action === "recommend" ? await operational(tx) : ready(),
      );
      assertRevision(state, update.revision);
      const selected =
        update.action === "save"
          ? update.policy
          : update.action === "reset"
            ? intersectPolicies(state.defaults, state.envelope)
            : recommendPolicy(state.profile, state, await metrics(tx, id));
      let ceiling = state.ceiling;
      let defaults = state.defaults;
      const expands = !fitsPolicy(selected, state.envelope);
      if (expands) {
        if (actor.role !== "ADMIN" || update.action !== "save")
          throw new ApiError(409, "POLICY_APPROVAL_REQUIRED");
        if (!fitsPolicy(selected, state.host))
          throw new ApiError(400, "POLICY_OUTSIDE_HARD_CAP");
        ceiling = structuredClone(state.envelope);
        ceiling.capabilities.image ||= selected.capabilities.image;
        ceiling.capabilities.document ||= selected.capabilities.document;
        for (const key of limitNames) {
          const current = ceiling.limits[key];
          ceiling.limits[key] = Math.max(current, selected.limits[key]);
        }
        defaults = intersectPolicies(defaults, ceiling);
        validateApproved(state.host, ceiling, defaults);
      }
      const saved = await savePolicy(tx, id, state, {
        ...snapshot(state),
        ceiling,
        defaults,
        selected,
      });
      if (expands) {
        await mirrorCeiling(tx, id, ceiling.limits);
        const metadata = {
          old: snapshot(state),
          new: saved,
          source: "admin_direct_save",
        };
        await logPolicy(
          tx,
          request.id,
          actor.id,
          id,
          "SERVICE_POLICY_CEILING",
          metadata,
        );
      }
      await logPolicy(tx, request.id, actor.id, id, "SERVICE_POLICY_SELECTED", {
        old: snapshot(state),
        new: saved,
        method: update.action,
      });
      return { revision: saved.revision };
    });
  });

  server.put(route + "/approval-ceiling", async (request) => {
    const actor = await account(request, config, ["ADMIN"]);
    const { id } = parse(target, request.params);
    const update = parse(adminChange, request.body);
    return transaction(async (tx) => {
      const state = stateFor(await scopedApp(tx, id, actor, true));
      assertRevision(state, update.revision);
      validateApproved(state.host, update.ceiling, update.defaults);
      const saved = await savePolicy(tx, id, state, {
        profile: update.profile,
        ceiling: update.ceiling,
        defaults: update.defaults,
        selected: intersectPolicies(state.selected, update.ceiling),
      });
      await mirrorCeiling(tx, id, update.ceiling.limits);
      await logPolicy(tx, request.id, actor.id, id, "SERVICE_POLICY_CEILING", {
        old: snapshot(state),
        new: saved,
      });
      return { revision: saved.revision };
    });
  });

  server.put(route + "/members", async (request) => {
    const actor = await account(request, config, ["ADMIN"]);
    const { id } = parse(target, request.params);
    const { accountIds, expectedAccountIds } = parse(membership, request.body);
    return transaction(async (tx) => {
      await scopedApp(tx, id, actor, true);
      const valid = await tx.account.count({
        where: { id: { in: accountIds }, status: "ACTIVE", role: "DEVELOPER" },
      });
      if (valid !== accountIds.length)
        throw new ApiError(400, "INVALID_SERVICE_MEMBER");
      const before = await tx.appDeveloper.findMany({
        where: { appId: id },
        select: { accountId: true },
      });
      const previous = before.map((row) => row.accountId);
      if (
        previous.length !== expectedAccountIds.length ||
        previous.some((id) => !expectedAccountIds.includes(id))
      )
        throw new ApiError(409, "POLICY_CONFLICT");
      await tx.appDeveloper.deleteMany({
        where: { appId: id, accountId: { notIn: accountIds } },
      });
      if (accountIds.length)
        await tx.appDeveloper.createMany({
          data: accountIds.map((accountId) => ({ appId: id, accountId })),
          skipDuplicates: true,
        });
      await tx.servicePolicyRequest.updateMany({
        where: {
          appId: id,
          status: "PENDING",
          requesterId: { notIn: accountIds },
        },
        data: {
          status: "SUPERSEDED",
          decidedAt: new Date(),
          reviewerId: actor.id,
        },
      });
      await logPolicy(tx, request.id, actor.id, id, "SERVICE_POLICY_MEMBERS", {
        old: previous,
        new: accountIds,
      });
      return { ok: true };
    });
  });

  server.post(route + "/requests", async (request, reply) => {
    const actor = await account(request, config, ["DEVELOPER"]);
    const { id } = parse(target, request.params);
    const { policy, revision: expected } = parse(approvalRequest, request.body);
    const created = await transaction(async (tx) => {
      const state = stateFor(await scopedApp(tx, id, actor, true));
      assertRevision(state, expected);
      if (!fitsPolicy(policy, state.host))
        throw new ApiError(400, "POLICY_OUTSIDE_HARD_CAP");
      if (fitsPolicy(policy, state.envelope))
        throw new ApiError(400, "POLICY_ALREADY_APPROVED");
      await tx.servicePolicyRequest.updateMany({
        where: { appId: id, requesterId: actor.id, status: "PENDING" },
        data: { status: "SUPERSEDED", decidedAt: new Date() },
      });
      const entry = await tx.servicePolicyRequest.create({
        data: {
          appId: id,
          requesterId: actor.id,
          requested: policy,
          revision: expected,
        },
        select: { id: true },
      });
      await logPolicy(
        tx,
        request.id,
        actor.id,
        id,
        "SERVICE_POLICY_REQUESTED",
        { old: state.selected, new: policy, approvalId: entry.id },
      );
      return entry;
    });
    return reply.code(201).send(created);
  });

  server.post(route + "/requests/:requestId", async (request) => {
    const actor = await account(request, config, ["ADMIN"]);
    const { id, requestId } = parse(
      target.extend({ requestId: z.uuid() }),
      request.params,
    );
    const review = parse(decision, request.body);
    return transaction(async (tx) => {
      const state = stateFor(await scopedApp(tx, id, actor, true));
      assertRevision(state, review.revision);
      const entry = await tx.servicePolicyRequest.findFirst({
        where: { id: requestId, appId: id },
      });
      if (!entry) throw new ApiError(404, "NOT_FOUND");
      if (entry.status !== "PENDING" || entry.revision !== state.revision)
        throw new ApiError(409, "POLICY_CONFLICT");
      let next = snapshot(state);
      if (review.decision === "approve") {
        const assigned = await tx.appDeveloper.findFirst({
          where: {
            appId: id,
            accountId: entry.requesterId,
            account: { role: "DEVELOPER", status: "ACTIVE" },
          },
        });
        if (!assigned) throw new ApiError(409, "POLICY_CONFLICT");
        const requested = parse(policySchema, entry.requested);
        validateApproved(state.host, review.ceiling, review.defaults);
        if (!fitsPolicy(requested, review.ceiling))
          throw new ApiError(400, "POLICY_REQUEST_NOT_COVERED");
        next = await savePolicy(
          tx,
          id,
          state,
          {
            ...next,
            ceiling: review.ceiling,
            defaults: review.defaults,
            selected: requested,
          },
          requestId,
        );
        await mirrorCeiling(tx, id, review.ceiling.limits);
      }
      const status = review.decision === "approve" ? "APPROVED" : "REJECTED";
      await tx.servicePolicyRequest.update({
        where: { id: requestId },
        data: { status, decidedAt: new Date(), reviewerId: actor.id },
      });
      await logPolicy(
        tx,
        request.id,
        actor.id,
        id,
        "SERVICE_POLICY_" + status,
        { old: snapshot(state), new: next, approvalId: requestId },
      );
      return { status, revision: next.revision };
    });
  });
}
