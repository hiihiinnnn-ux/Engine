# Public API

The public OpenAPI 3.1 document is served at GET /openapi.json. Availability uses GET /health/live for process liveness and GET /health/ready for PostgreSQL and enabled inference configuration. With billable inference disabled the dashboard remains available and inference readiness reports unavailable. The probe does not generate a completion.

Use a mini-app bearer key to call `GET /v1/capabilities`. It returns only the key's own app ID, effective limits, available and enabled modalities, formats, and the lower of the available app and shared budgets. A revoked key receives 401, and a disabled app receives 403. Treat remaining budget as a snapshot. Admission reserves the full estimate and may reject a concurrent request.

`POST /v1/chat/completions` requires `app_id`, `user_id` and `messages`. Each message has role `user` or `assistant`. String content continues to work. Typed content may include `{"type":"text","text":"..."}` and, only on a user message, one attachment for the entire request. End the message list with a user message. `max_tokens` and `stream` are optional. Engine clamps output and rejects unexpected fields, including system, model, tools and provider overrides.

| Attachment         | Content part                                                                | Transport                                                                                                 |
| ------------------ | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Verified PNG       | `{"type":"image_url","image_url":{"url":"data:image/png;base64,<base64>"}}` | Engine validates the PNG and strips auxiliary chunks before sending it to the pinned OpenRouter endpoint. |
| UTF-8 text         | `{"type":"document","mime_type":"text/plain","data":"<base64>"}`            | Engine extracts validated UTF-8 locally and sends it as user text.                                        |
| Supported text PDF | `{"type":"document","mime_type":"application/pdf","data":"<base64>"}`       | Engine sends only extracted user text. See [supported PDF syntax](SERVICE-LIMITS.md).                     |

All attachments are inline canonical base64. There are no remote URLs, public uploads, archives, audio or video. Engine returns text only. The chat JSON envelope is limited to 1,650,000 bytes before parsing, including base64 and JSON overhead. Payload limits can be lower for a particular app.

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

| HTTP    | Code                                                                                                | Meaning                                                                                      |
| ------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 413     | `PAYLOAD_TOO_LARGE`, `TEXT_TOO_LARGE`, `MEDIA_TOO_LARGE`, `MEDIA_COUNT_EXCEEDED`                    | Ingress, text, decoded bytes, dimensions, document pages/text or attachment count exceeded.  |
| 415/422 | `UNSUPPORTED_MEDIA_TYPE`, `UNSUPPORTED_MODALITY`, `INVALID_MEDIA`                                   | Unsupported format, encoded HTTP body or invalid attachment.                                 |
| 422/503 | `MODALITY_DISABLED`, `MODALITY_UNAVAILABLE`                                                         | App policy disabled this modality, or eligibility and upstream limits could not be verified. |
| 422     | `UNSUPPORTED_PDF`, `SCANNED_PDF_UNSUPPORTED`, `DOCUMENT_PROCESSING_LIMIT`                           | PDF syntax or scan cannot be processed by the bounded text extractor.                        |
| 429     | `DAILY_APP_MEDIA_LIMIT_EXCEEDED`, `DAILY_USER_MEDIA_LIMIT_EXCEEDED`                                 | Media quotas share a UTC daily window across image and document inputs.                      |
| 429     | `APP_MONTHLY_BUDGET_EXCEEDED`, `APP_CONCURRENCY_LIMIT_EXCEEDED`, `MEDIA_CONCURRENCY_LIMIT_EXCEEDED` | App budget, app inference concurrency or local media processing slots exhausted.             |

Errors include `error.code` and, after ingress, `error.request_id`. `Retry-After` and `error.retry_after` use seconds where applicable. Provider errors may still represent billable generations. Applications should make retries a deliberate user action.

The control plane also uses ACCOUNT_DISABLED and PASSWORD_CHANGE_REQUIRED. Dashboard control routes are separate from this public API.

The dashboard's authenticated `/api/control/service-limits` routes are also described in OpenAPI. They require the existing console session and same-origin CSRF header on mutations. Mini-app bearer keys grant capabilities and inference only.
