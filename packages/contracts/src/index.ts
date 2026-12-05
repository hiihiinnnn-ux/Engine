import { z } from "zod";
import { chatBodyLimit, documentMime } from "./service-limits";

export const appId = z.string().regex(/^[a-zA-Z0-9_.-]{1,128}$/);
export const userId = z
  .string()
  .min(1)
  .max(128)
  .refine((value) => !/\p{C}/u.test(value));
export const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const password = z.string().min(12).max(128);
const textContent = z.string().min(1).max(32_768);
const base64 = z.string().min(4).max(chatBodyLimit);
const contentPart = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("text"), text: textContent }),
  z.strictObject({
    type: z.literal("image_url"),
    image_url: z.strictObject({ url: z.string().min(1).max(chatBodyLimit) }),
  }),
  z.strictObject({
    type: z.literal("document"),
    mime_type: z.enum(documentMime),
    data: base64,
  }),
]);
export const chat = z.strictObject({
  app_id: appId,
  user_id: userId,
  messages: z
    .array(
      z.strictObject({
        role: z.enum(["user", "assistant"]),
        content: z.union([textContent, z.array(contentPart).min(1).max(8)]),
      }),
    )
    .min(1)
    .max(32)
    .refine((messages) => messages.at(-1)?.role === "user"),
  max_tokens: z.number().int().positive().max(65_536).optional(),
  stream: z.boolean().default(false),
});
export type Chat = z.infer<typeof chat>;
const miniApps = z
  .array(
    z.strictObject({
      id: appId,
      name: z.string().trim().min(1).max(160),
      description: z.string().max(2_000).nullable(),
      logo_url: z.url({ protocol: /^https$/ }).nullable(),
      is_enabled: z.boolean(),
      updated_at: z.iso.datetime({ offset: true }),
    }),
  )
  .max(5_000)
  .refine((apps) => new Set(apps.map((app) => app.id)).size === apps.length);

export const sourceApps = z
  .strictObject({ mini_apps: miniApps })
  .transform(({ mini_apps }) =>
    mini_apps.map((app) => ({
      id: app.id,
      name: app.name,
      description: app.description ?? "",
      logoUrl: app.logo_url,
      status: app.is_enabled ? ("active" as const) : ("stopped" as const),
      updatedAt: app.updated_at,
    })),
  );
export const appSettings = z.strictObject({
  enabled: z.boolean(),
  dailyLimit: z.number().int().min(1).max(100_000),
  userDailyLimit: z.number().int().min(1).max(100_000),
  maxOutput: z.number().int().min(1).max(8_192),
  instructions: z.string().max(4_000),
});
export const engineSettings = z.strictObject({
  instructions: z.string().max(4_000),
  paused: z.boolean(),
});

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public retryAfter?: number,
  ) {
    super(code);
  }
}
export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ApiError(400, "INVALID_REQUEST");
  return parsed.data;
}
export const wire = (value: unknown) =>
  JSON.parse(
    JSON.stringify(value, (_, field) =>
      typeof field === "bigint" ? field.toString() : field,
    ),
  );
