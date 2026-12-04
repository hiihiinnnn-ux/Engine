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
            required: ["code", "request_id"],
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

export const openApi = {
  openapi: "3.1.0",
  info: { title: "Alsaf AI Engine", version: "1.0.0" },
  components: {
    securitySchemes: { MiniAppKey: { type: "http", scheme: "bearer" } },
  },
  paths: {
    "/v1/chat/completions": {
      post: {
        operationId: "complete",
        security: [{ MiniAppKey: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                additionalProperties: false,
                required: ["app_id", "user_id", "messages"],
                properties: {
                  app_id: {
                    type: "string",
                    pattern: "^[a-zA-Z0-9_.-]{1,128}$",
                  },
                  user_id: { type: "string", minLength: 1, maxLength: 128 },
                  messages: {
                    type: "array",
                    minItems: 1,
                    maxItems: 32,
                    items: {
                      type: "object",
                      additionalProperties: false,
                      required: ["role", "content"],
                      properties: {
                        role: { type: "string", enum: ["user", "assistant"] },
                        content: {
                          type: "string",
                          minLength: 1,
                          maxLength: 32768,
                        },
                      },
                    },
                  },
                  max_tokens: { type: "integer", minimum: 1, maximum: 65536 },
                  stream: { type: "boolean", default: false },
                },
              },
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
            [400, 401, 403, 413, 429, 502, 503, 504].map((code) => [
              code,
              error,
            ]),
          ),
        },
      },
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
