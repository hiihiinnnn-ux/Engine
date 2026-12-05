import { z } from "zod";

export const imageMime = "image/png";
export const documentMime = ["text/plain", "application/pdf"] as const;
export const hardLimits = {
  textBytes: 65_536,
  outputTokens: 8_192,
  dailyApp: 100_000,
  dailyUser: 100_000,
  concurrent: 1_000,
  monthlyCents: 800,
  imageBytes: 512 * 1024,
  imageEdge: 1024,
  documentBytes: 1024 * 1024,
  documentPages: 5,
  documentTextBytes: 16 * 1024,
  dailyMediaApp: 50,
  dailyMediaUser: 10,
};
// One attachment of either kind. Includes base64 and the largest legacy text envelope.
export const chatBodyLimit = 1_650_000;
export const profiles = ["chat", "vision", "document", "media"] as const;
export const capabilitySchema = z.strictObject({
  image: z.boolean(),
  document: z.boolean(),
});
const cap = (max: number) => z.number().int().min(1).max(max);
export const limitsSchema = z.strictObject({
  textBytes: cap(hardLimits.textBytes),
  outputTokens: cap(hardLimits.outputTokens),
  dailyApp: cap(hardLimits.dailyApp),
  dailyUser: cap(hardLimits.dailyUser),
  concurrent: cap(hardLimits.concurrent),
  monthlyCents: cap(hardLimits.monthlyCents),
  imageBytes: cap(hardLimits.imageBytes),
  imageEdge: cap(hardLimits.imageEdge),
  documentBytes: cap(hardLimits.documentBytes),
  documentPages: cap(hardLimits.documentPages),
  documentTextBytes: cap(hardLimits.documentTextBytes),
  dailyMediaApp: cap(hardLimits.dailyMediaApp),
  dailyMediaUser: cap(hardLimits.dailyMediaUser),
});
export const policySchema = z
  .strictObject({
    capabilities: capabilitySchema,
    limits: limitsSchema,
  })
  .refine(
    ({ limits }) =>
      limits.dailyUser <= limits.dailyApp &&
      limits.dailyMediaUser <= limits.dailyMediaApp,
  );
export const profileSchema = z.enum(profiles);
export type Policy = z.infer<typeof policySchema>;
export type Limits = Policy["limits"];
export type Profile = z.infer<typeof profileSchema>;
export type Modality = "TEXT" | "IMAGE" | "DOCUMENT";

export const limitNames = Object.keys(hardLimits) as (keyof Limits)[];

export function fitsPolicy(value: Policy, ceiling: Policy) {
  return (
    (!value.capabilities.image || ceiling.capabilities.image) &&
    (!value.capabilities.document || ceiling.capabilities.document) &&
    limitNames.every((key) => value.limits[key] <= ceiling.limits[key])
  );
}

export function intersectPolicies(a: Policy, b: Policy): Policy {
  const limits = { ...a.limits };
  for (const key of limitNames)
    limits[key] = Math.min(a.limits[key], b.limits[key]);
  return {
    capabilities: {
      image: a.capabilities.image && b.capabilities.image,
      document: a.capabilities.document && b.capabilities.document,
    },
    limits,
  };
}
