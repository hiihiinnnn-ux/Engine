# Public API

The public OpenAPI 3.1 document is served at GET /openapi.json. Availability uses GET /health/live for process liveness and GET /health/ready for PostgreSQL and enabled inference configuration. With billable inference disabled the dashboard remains available and inference readiness reports unavailable. The probe does not generate a completion.

POST /v1/chat/completions takes Authorization: Bearer followed by a mini-application key. The JSON body requires app_id, user_id and messages. Each message contains role (user or assistant) and string content. End the message list with a user message. max_tokens and stream are optional. The engine clamps output and rejects unexpected fields, including system, model, tools and provider overrides.

For a non-streaming response, choices[0].message.content is the completion. Streaming sends data events with choices[0].delta.content when a chunk contains text. A terminal data event contains usage and finish_reason followed by a data event containing [DONE]. An interrupted upstream sends an error event when the downstream connection is writable. Inspect the event body before accumulating its text. The response id is the engine request ID. Cost is an exact USD decimal string when reported. The usage cost is null when only token counts are available. When neither is available, usage is null.

| HTTP    | Code                                                 | Meaning                                                       |
| ------- | ---------------------------------------------------- | ------------------------------------------------------------- |
| 400/413 | INVALID_REQUEST                                      | Invalid or oversized payload                                  |
| 401     | INVALID_API_KEY / API_KEY_REVOKED                    | Unknown or revoked application credential                     |
| 403     | APP_ID_MISMATCH / APP_DISABLED                       | App binding or application status failed                      |
| 429     | DAILY_APP_LIMIT_EXCEEDED / DAILY_USER_LIMIT_EXCEEDED | Retry after the UTC daily reset                               |
| 429     | MONTHLY_BUDGET_EXCEEDED                              | Available reservation capacity exhausted                      |
| 429     | CONCURRENCY_LIMIT_EXCEEDED                           | Current admission capacity exhausted                          |
| 502/504 | PROVIDER_ERROR / PROVIDER_TIMEOUT                    | Upstream failure or timeout                                   |
| 503     | SERVICE_UNAVAILABLE                                  | Operational pause, dependency unavailable or provider missing |

Errors include error.code and error.request_id. Retry-After and error.retry_after use seconds where applicable. Provider errors may still represent billable generations. Applications should make retries a deliberate user action.

The control plane also uses ACCOUNT_DISABLED and PASSWORD_CHANGE_REQUIRED. Dashboard control routes are separate from this public API.
