import { z } from "zod";
import { chat } from "../../../packages/contracts/src/index";
import {
  hardLimits,
  policySchema,
  limitNames,
} from "../../../packages/contracts/src/service-limits";

const errors = [
  "INVALID_API_KEY",
  "API_KEY_REVOKED",
  "APP_ID_MISMATCH",
  "APP_DISABLED",
  "ACCOUNT_DISABLED",
  "DAILY_APP_LIMIT_EXCEEDED",
  "DAILY_USER_LIMIT_EXCEEDED",
  "MONTHLY_BUDGET_EXCEEDED",
  "CONCURRENCY_LIMIT_EXCEEDED",
  "APP_CONCURRENCY_LIMIT_EXCEEDED",
  "APP_MONTHLY_BUDGET_EXCEEDED",
  "DAILY_APP_MEDIA_LIMIT_EXCEEDED",
  "DAILY_USER_MEDIA_LIMIT_EXCEEDED",
  "MEDIA_CONCURRENCY_LIMIT_EXCEEDED",
  "PAYLOAD_TOO_LARGE",
  "TEXT_TOO_LARGE",
  "MEDIA_TOO_LARGE",
  "MEDIA_COUNT_EXCEEDED",
  "INVALID_MEDIA",
  "MODALITY_DISABLED",
  "MODALITY_UNAVAILABLE",
  "UNSUPPORTED_MODALITY",
  "UNSUPPORTED_MEDIA_TYPE",
  "UNSUPPORTED_PDF",
  "SCANNED_PDF_UNSUPPORTED",
  "DOCUMENT_PROCESSING_LIMIT",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CSRF_REQUIRED",
  "PASSWORD_CHANGE_REQUIRED",
  "POLICY_APPROVAL_REQUIRED",
  "POLICY_OUTSIDE_HARD_CAP",
  "POLICY_ALREADY_APPROVED",
  "POLICY_REQUEST_NOT_COVERED",
  "POLICY_CONFLICT",
  "INVALID_SERVICE_MEMBER",
  "INVALID_REQUEST",
  "PROVIDER_ERROR",
  "PROVIDER_TIMEOUT",
  "SERVICE_UNAVAILABLE",
];
const error = {
  description: "Machine-readable error",
  headers: {
    "X-Request-Id": { schema: { type: "string", format: "uuid" } },
    "Retry-After": { schema: { type: "integer" } },
  },
  content: {
    "application/json": {
      schema: {
        type: "object",
        required: ["error"],
        properties: {
          error: {
            type: "object",
            required: ["code"],
            properties: {
              code: { type: "string", enum: errors },
              request_id: { type: "string", format: "uuid" },
              retry_after: { type: "integer" },
            },
          },
        },
      },
    },
  },
};
const healthResponse = (description: string, status: string) => ({
  description,
  content: {
    "application/json": {
      schema: {
        type: "object",
        required: ["status"],
        properties: { status: { const: status } },
      },
    },
  },
});
const schema = (value: z.ZodType) => {
  const { $schema, ...fields } = z.toJSONSchema(value, { io: "input" });
  void $schema;
  return fields;
};
const json = (schema: object) => ({ "application/json": { schema } });
const policy = { $ref: "#/components/schemas/ServicePolicy" };
const adminEnvelope = { ceiling: policy, defaults: policy };
const idParameters = [
  { name: "appId", in: "path", required: true, schema: { type: "string" } },
];
const revision = { type: "integer", minimum: 0 };
const controlSecurity = [{ ConsoleSession: [] }];
const csrf = {
  name: "X-Alsaf-CSRF",
  in: "header",
  required: true,
  schema: { const: "1" },
};
const responses = (description: string, status = 200) => ({
  [status]: { description },
  ...Object.fromEntries(
    [400, 401, 403, 404, 409, 503].map((status) => [status, error]),
  ),
});
const controlMutation = (
  description: string,
  body: object,
  status = 200,
  extra: object[] = [],
) => ({
  description,
  security: controlSecurity,
  parameters: [...idParameters, csrf, ...extra],
  requestBody: { required: true, content: json(body) },
  responses: responses("Policy mutation accepted", status),
});
const strictObject = (properties: Record<string, object>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const checklist = strictObject(
  Object.fromEntries(
    ["text", "image", "document", "audio", "video"].map((key) => [
      key,
      { type: "boolean" },
    ]),
  ),
);

export const openApi = {
  openapi: "3.1.0",
  info: { title: "Alsaf AI Engine", version: "1.1.0" },
  components: {
    securitySchemes: {
      MiniAppKey: { type: "http", scheme: "bearer" },
      ConsoleSession: { type: "apiKey", in: "cookie", name: "alsaf_access" },
    },
    schemas: { ServicePolicy: schema(policySchema) },
  },
  paths: {
    "/v1/capabilities": {
      get: {
        operationId: "getAppCapabilities",
        security: [{ MiniAppKey: [] }],
        description:
          "Report the calling key's effective input policy and the remaining shared or app budget, whichever is lower. Output is text only.",
        responses: {
          ...responses("Effective app capabilities"),
          "200": {
            description: "Effective app capabilities",
            content: json(
              strictObject({
                app_id: { type: "string" },
                model: { type: "string" },
                output: { type: "array", items: { const: "text" } },
                modalities: checklist,
                available: checklist,
                max_request_bytes: { type: "integer" },
                max_attachments_per_request: {
                  type: "integer",
                  minimum: 0,
                  maximum: 1,
                },
                limits: strictObject(
                  Object.fromEntries(
                    limitNames.map((key) => [
                      key,
                      { type: "integer", minimum: 1, maximum: hardLimits[key] },
                    ]),
                  ),
                ),
                formats: {
                  type: "object",
                  additionalProperties: {
                    type: "array",
                    items: { type: "string" },
                  },
                },
                budget: strictObject({
                  remaining_usd: { type: "number", minimum: 0 },
                  window: { const: "monthly" },
                }),
              }),
            ),
          },
        },
      },
    },
    "/v1/chat/completions": {
      post: {
        operationId: "complete",
        description:
          "Supports legacy string content or typed text and one optional inline attachment across user messages. Use GET /v1/capabilities to discover enabled formats. Documents are extracted locally, and approved images and extracted text are sent to OpenRouter. Audio, video and external URLs are unsupported.",
        security: [{ MiniAppKey: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: schema(chat),
            },
          },
        },
        responses: {
          "200": {
            description: "Completion or an SSE stream ending with [DONE]",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: [
                    "id",
                    "object",
                    "created",
                    "model",
                    "choices",
                    "usage",
                  ],
                  properties: {
                    id: { type: "string" },
                    object: { const: "chat.completion" },
                    created: { type: "integer" },
                    model: { type: "string" },
                    choices: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          index: { type: "integer" },
                          finish_reason: { type: "string" },
                          message: {
                            type: "object",
                            properties: {
                              role: { const: "assistant" },
                              content: { type: "string" },
                            },
                          },
                        },
                      },
                    },
                    usage: {
                      type: ["object", "null"],
                      properties: {
                        prompt_tokens: { type: "integer" },
                        completion_tokens: { type: "integer" },
                        total_tokens: { type: "integer" },
                        cost_usd: { type: ["string", "null"] },
                      },
                    },
                  },
                },
              },
              "text/event-stream": { schema: { type: "string" } },
            },
          },
          ...Object.fromEntries(
            [400, 401, 403, 413, 415, 422, 429, 502, 503, 504].map((code) => [
              code,
              error,
            ]),
          ),
        },
      },
    },
    "/api/control/service-limits": {
      get: {
        security: controlSecurity,
        responses: responses(
          "Applications assigned to the signed-in developer, or all applications for an administrator",
        ),
      },
    },
    "/api/control/service-limits/{appId}": {
      get: {
        security: controlSecurity,
        parameters: idParameters,
        responses: responses(
          "Selected, effective, approved and recommended policy, displays and approval requests",
        ),
      },
      put: controlMutation(
        "Save selected limits (administrators can approve and apply increases within host caps), restore approved defaults or apply the deterministic recommendation.",
        {
          oneOf: ["save", "reset", "recommend"].map((action) =>
            strictObject({
              action: { const: action },
              revision,
              ...(action === "save" ? { policy } : {}),
            }),
          ),
        },
      ),
    },
    "/api/control/service-limits/{appId}/approval-ceiling": {
      put: controlMutation(
        "Administrator only. Set the app profile, ceiling and approved defaults.",
        strictObject({
          revision,
          profile: { enum: ["chat", "vision", "document", "media"] },
          ...adminEnvelope,
        }),
      ),
    },
    "/api/control/service-limits/{appId}/members": {
      put: controlMutation(
        "Administrator only. Replace the assigned active developer IDs.",
        strictObject(
          Object.fromEntries(
            ["accountIds", "expectedAccountIds"].map((key) => [
              key,
              {
                type: "array",
                items: { type: "string", format: "uuid" },
                uniqueItems: true,
                maxItems: 100,
              },
            ]),
          ),
        ),
      ),
    },
    "/api/control/service-limits/{appId}/requests": {
      post: controlMutation(
        "Assigned developer only. Request limits beyond the approved ceiling and within host bounds.",
        strictObject({ revision, policy }),
        201,
      ),
    },
    "/api/control/service-limits/{appId}/requests/{requestId}": {
      post: controlMutation(
        "Administrator only. Approve and apply or reject a pending request.",
        {
          oneOf: [
            strictObject({
              revision,
              decision: { const: "approve" },
              ...adminEnvelope,
            }),
            strictObject({ revision, decision: { const: "reject" } }),
          ],
        },
        200,
        [
          {
            name: "requestId",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
      ),
    },
    "/health/live": {
      get: {
        responses: { "200": healthResponse("Engine process is running", "ok") },
      },
    },
    "/health/ready": {
      get: {
        responses: {
          "200": healthResponse("Dependencies configured and healthy", "ready"),
          "503": healthResponse(
            "A dependency is unavailable or inference is paused",
            "unavailable",
          ),
        },
      },
    },
  },
};
