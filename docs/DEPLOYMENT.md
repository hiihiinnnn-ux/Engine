# Zero-cost pilot deployment

The project has a **$0 infrastructure ceiling**. Render provisions no services from render.yaml. Vercel automatic Git deployments are disabled in source and GitHub Actions performs verification only. The supported pilot runs the Node gateway and Next.js dashboard on loopback, with PostgreSQL on the same machine or the existing Neon Free project. [Local setup](../README.md)

| Option                  | Pilot status and cost controls                                                                                                                                                                                                         |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing machine        | Runs both processes and a local PostgreSQL database. No hosted compute, datastore, worker, storage or deployment bill. Availability follows the host.                                                                                  |
| Neon Free               | The project has separate production and testing branches. Use pooled runtime and direct migration URLs, keep the organization on Free, and allow automatic idle suspension. When Free quotas are exhausted, accept the provider limit. |
| Render Free             | Cold starts and workspace-level bandwidth and build limits apply. Render can bill overages when a payment method is present, so the repository provisions zero Render services.                                                        |
| Vercel Hobby            | The existing project can be retained without running a deployment. A cloud pilot needs verified Hobby eligibility and a gateway with a defensible zero-cost host.                                                                      |
| Cloudflare Workers Free | Free quotas are bounded. The current Fastify server, Prisma engine and native Argon2 library require Node runtime capabilities beyond a drop-in Workers deployment. Keeping the pilot on Node preserves streaming and authentication.  |

[Render Free terms and limits](https://render.com/docs/free) · [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Neon Free quotas](https://neon.com/pricing) · [Workers Free limits](https://developers.cloudflare.com/workers/platform/limits/)

## Database and request-driven settlement

Apply pnpm db:migrate through the dedicated direct Neon URL when using Neon. Apply packages/database/runtime-role.sql as the migration owner and assign the group to a dedicated login. The server uses the pooled DATABASE_URL. Historic budget, usage, account and audit tables are retained.

The engine settles each completed generation from the durable PostgreSQL outbox. Eligible inference requests and authenticated analytics reads recover due jobs in bounded batches. Idle instances run no settlement polling or database keepalive. Pending reservations survive sleep or restart and are reviewed on later traffic. Avoid external readiness probes that keep Neon active. Confirm readiness on demand using /health/ready.

## OpenRouter is the only authorized expenditure

Billable inference starts disabled. Supply a dedicated inference key with a positive **monthly key limit of $8 or less**, include BYOK in that key limit, and keep the account’s BYOK routing and automatic credit top-ups disabled for the pilot. OpenRouter returns key limit and remaining credit before each generation. The engine rejects unrestricted or incorrectly configured keys and checks that the remaining credit covers the request's reservation. Enable OPENROUTER_ALLOW_BILLABLE_INFERENCE only after verifying that the account funding and billing settings enforce the expenditure cap. A key-level cap is measured against provider usage and complements the atomic PostgreSQL ledger. Keep the pilot in its default disabled mode if those financial controls cannot be established.

The app retains unknown-cost reservations. Provider accounting and key balance updates may lag, so a provider limit alone does not establish an absolute external billing guarantee. The project assumes an exclusive dedicated key, builds a conservative request reserve, and never auto-retries billable inference. See [OpenRouter key details](https://openrouter.ai/docs/api/api-reference/api-keys/get-current-key) and [Operations](OPERATIONS.md).
