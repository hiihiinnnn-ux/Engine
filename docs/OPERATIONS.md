# Operations

## Defaults

| Setting                        | Default                                                                                                                                           |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inference model                | qwen/qwen3.5-flash-02-23                                                                                                                          |
| Monthly budget                 | USD 8, UTC calendar month                                                                                                                         |
| Warning                        | USD 6.40 of verified cost                                                                                                                         |
| Quota reset                    | 00:00 UTC                                                                                                                                         |
| Request limits                 | 32 messages, 16,384 UTF-8 bytes including instructions                                                                                            |
| Output and concurrency         | 2,048 maximum output tokens engine-wide, 32 active jobs                                                                                           |
| Provider deadlines             | 45 seconds                                                                                                                                        |
| Provider zero-retention filter | OPENROUTER_ZDR defaults to false. Enable only when the exact model can route under that policy. Data collection remains denied for every request. |
| Catalog price ceilings         | USD 0.065 per million input tokens and USD 0.26 per million output tokens                                                                         |
| Local origins                  | Engine http://127.0.0.1:4100 and dashboard http://localhost:3000                                                                                  |

Update price ceilings only after verifying the provider catalog and rerunning the budget tests. Pricing guards use the model’s token prices and a conservative UTF-8 message envelope. Provider charging can differ from local estimates because of upstream billing, tokenization, cancellation or incidents. An independently configured provider-side key limit is an additional safeguard. Paid inference depends on available provider credits.

## Pending usage

Review READY and PENDING jobs if metrics are behind. Preserve unknown dispatched reservations and reconcile against the provider’s generation activity. Jobs without provider IDs require operator verification. Never assume a zero charge from missing usage. A provider charge can exceed an individual estimate, in which case the ledger records actual cost and refuses further admission when capacity is exhausted. Each request is assigned to the UTC month at gateway admission.

## Retention and availability

Usage and audit history persist across account or application changes. Before processing student identifiers, agree on a retention period with the Alsaf owner and arrange a reviewed archival and deletion policy. The engine never persists prompts or outputs. Review Neon Free backup retention and quota limits before moving from a local database. PostgreSQL preserves login throttles, usage, quotas, financial reservations and account state through gateway restarts.

Monitor liveness, inference readiness, failure rates, gateway processing, first-token latency and the unresolved-job count. A live health check confirms process availability. Readiness confirms dependencies and configured provider access. Provider reachability and success require a separate authorized smoke test with the pilot billing controls verified.

## Service Limits rollout

Keep `ALSAF_VERIFIED_IMAGE_INPUT` and `ALSAF_DOCUMENT_INPUT` unset or `false` until the release is verified. Setting either to `true` makes that capability eligible for administrator approval, and every migrated app still defaults to text. Refresh the exact route and pricing evidence when the provider, model, or price policy changes. A failed metadata lookup, extra surcharge, increased price or larger context blocks the image route. Existing OpenRouter secrets and privacy filters stay in place.

Image admission reserves up to the pinned endpoint's full 1,000,000 input tokens and the request's bounded output. This deliberately over-reserves while the request is pending. It uses the configured token price ceilings and zero per-image/request surcharge. Documents are parsed locally and costed from the actual extracted text sent to the model. Daily media quotas and concurrency sit alongside the existing monthly shared $8 cap. Unknown-cost reservations remain held. See the [operator and developer workflow](SERVICE-LIMITS.md).
