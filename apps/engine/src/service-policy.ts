import type { AppServicePolicy, AppSettings } from "@prisma/client";
import {
  type Policy,
  type Profile,
  hardLimits,
  intersectPolicies,
  policySchema,
  profileSchema,
} from "../../../packages/contracts/src/service-limits";
import { DOLLAR, type Config } from "../../../packages/configuration/src/index";
import { ApiError } from "../../../packages/contracts/src/index";
import type { Tx } from "../../../packages/database/src/index";

export const cent = DOLLAR / 100n;
export const supportedFormats = {
  image: ["image/png"],
  document: ["text/plain", "application/pdf"],
  audio: [],
  video: [],
};

export function hostPolicy(config: Config): Policy {
  return {
    capabilities: { image: true, document: true },
    limits: {
      ...hardLimits,
      textBytes: Math.min(hardLimits.textBytes, config.MAX_INPUT_BYTES),
      outputTokens: Math.min(hardLimits.outputTokens, config.MAX_OUTPUT_TOKENS),
      concurrent: Math.min(
        hardLimits.concurrent,
        config.MAX_CONCURRENT_REQUESTS,
      ),
    },
  };
}

export function defaultPolicy(
  config: Config,
  settings: AppSettings | null,
): Policy {
  const host = hostPolicy(config);
  return {
    capabilities: { image: false, document: false },
    limits: {
      ...host.limits,
      outputTokens: Math.min(
        settings?.maxOutput ?? 512,
        host.limits.outputTokens,
      ),
      dailyApp: settings?.dailyLimit ?? 200,
      dailyUser: Math.min(
        settings?.userDailyLimit ?? 20,
        settings?.dailyLimit ?? 200,
      ),
    },
  };
}

function storedPolicy(value: unknown) {
  const parsed = policySchema.safeParse(value);
  if (!parsed.success) throw new ApiError(503, "SERVICE_UNAVAILABLE");
  return parsed.data;
}

export function policyState(
  config: Config,
  settings: AppSettings | null,
  saved: AppServicePolicy | null,
  providerReady: boolean,
) {
  const legacy = defaultPolicy(config, settings);
  const host = hostPolicy(config);
  const ceiling = saved ? storedPolicy(saved.ceiling) : legacy;
  const defaults = saved ? storedPolicy(saved.defaults) : legacy;
  const selected = saved ? storedPolicy(saved.selected) : legacy;
  const envelope = intersectPolicies(ceiling, host);
  const available = {
    text: providerReady,
    image: providerReady && config.ALSAF_VERIFIED_IMAGE_INPUT,
    document: providerReady && config.ALSAF_DOCUMENT_INPUT,
    audio: false,
    video: false,
  };
  const effective = intersectPolicies(intersectPolicies(selected, envelope), {
    capabilities: available,
    limits: host.limits,
  });
  return {
    host,
    profile: saved ? profileSchema.parse(saved.profile) : ("chat" as const),
    revision: saved?.revision ?? 0,
    ceiling,
    defaults,
    selected,
    envelope,
    available,
    effective,
  };
}

export function recommendPolicy(
  profile: Profile,
  state: ReturnType<typeof policyState>,
  activity: { recentAppPeak: number; recentMediaPeak: number },
) {
  const profileOutput = { chat: 512, vision: 768, document: 1024, media: 1024 };
  const recommended = structuredClone(state.envelope);
  const { limits } = recommended;
  limits.outputTokens = Math.min(limits.outputTokens, profileOutput[profile]);
  limits.dailyApp = Math.min(
    limits.dailyApp,
    Math.max(50, Math.ceil(activity.recentAppPeak * 1.25)),
  );
  limits.dailyUser = Math.min(limits.dailyUser, limits.dailyApp, 20);
  limits.concurrent = Math.min(limits.concurrent, 4);
  limits.dailyMediaApp = Math.min(
    limits.dailyMediaApp,
    Math.max(5, Math.ceil(activity.recentMediaPeak * 1.25)),
  );
  limits.dailyMediaUser = Math.min(
    limits.dailyMediaUser,
    limits.dailyMediaApp,
    3,
  );
  recommended.capabilities.image &&=
    state.available.image && (profile === "vision" || profile === "media");
  recommended.capabilities.document &&=
    state.available.document && (profile === "document" || profile === "media");
  return recommended;
}

export async function appSpend(tx: Tx, appId: string, month: Date) {
  const [totals] = await tx.$queryRaw<{ consumed: bigint }[]>`
    SELECT COALESCE(SUM(CASE WHEN "state" = 'SETTLED' THEN COALESCE("cost", "estimate") ELSE "estimate" END), 0)::bigint AS consumed
    FROM "UsageJob" WHERE "appId" = ${appId} AND "periodStart" = ${month.toISOString().slice(0, 10)}::date
  `;
  return totals.consumed;
}
