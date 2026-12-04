# Deployment

## Platform layout

| Service    | Target                             | Configuration                                                             |
| ---------- | ---------------------------------- | ------------------------------------------------------------------------- |
| PostgreSQL | Dedicated Neon project, Frankfurt  | production and testing branches, direct migration URL, pooled runtime URL |
| Engine     | Render Frankfurt web service       | Node 24, always-on, /health/live                                          |
| Settlement | Render Frankfurt worker            | Node 24, same project database and dedicated provider credentials         |
| Redis      | Render Frankfurt private Key Value | Persistent paid plan, noeviction                                          |
| Dashboard  | Vercel Next.js project             | apps/dashboard root, include workspace sources, Frankfurt functions       |

The region choice co-locates PostgreSQL, Redis and the engine. Measure engine↔PostgreSQL, engine↔Redis, and engine↔OpenRouter timing after deployment. OpenRouter exposes a routing service and the generation’s actual model-host path may differ from the API ingress.

## Procedure

1. Use a direct Neon URL to run pnpm db:migrate. Apply packages/database/runtime-role.sql on each branch and grant alsaf_runtime to the dedicated runtime login. Set DATABASE_URL to the pooled runtime URL. Supply DIRECT_DATABASE_URL only to the migration process. The isolated CI database uses a local PostgreSQL container.
2. Set distinct 32-byte base64url credentials for KEYS_ENCRYPTION_SECRET, KEYS_FINGERPRINT_SECRET, ACCESS_TOKEN_SECRET, REFRESH_TOKEN_SECRET and DASHBOARD_PROXY_SECRET. Supply OPENROUTER_API_KEY through Render’s secret configuration and provision a dedicated OpenRouter key with its own monthly spend threshold. Add a rotated ALSAF_ENGINE_SECRET to the engine if the source endpoint is available. Leave ALLOWED_ORIGINS empty for backend-only inference. Set both exact HTTPS origins.
3. Import the committed render.yaml Blueprint in the authorized Render workspace. It provisions two paid compute services and a paid private datastore. Git deploys wait for GitHub checks. Schema migrations precede the engine start. The worker tolerates startup while migrations are pending and publishes its heartbeat after a successful poll.
4. Link the existing GitHub repository in Vercel. Configure apps/dashboard as its root with files from outside the root enabled. Set DASHBOARD_URL, ENGINE_PUBLIC_URL and DASHBOARD_PROXY_SECRET only. Enable the production GitHub Actions job via DASHBOARD_DEPLOY_ENABLED after the Vercel credential, VERCEL_ORG_ID, VERCEL_PROJECT_ID and public origin variables are in place. The workflow checks the current main head before deployment and verifies the public routes.
5. Bootstrap the first administrator through an authorized shell using a temporary password. Remove bootstrap variables after use. Check public liveness, readiness and OpenAPI. Confirm private login, sync, streaming, cost, and production Git SHA from each hosting dashboard.

The prepared Render plans total about $24/month before workspace and usage charges. The worker polls PostgreSQL once per second. At a continuous 0.25 CU, Neon Launch compute would be about $19–$20/month before storage, and the Neon Free allocation would be exhausted. Vercel Pro starts at $20/month if a new Pro plan is needed. The $8 inference cap is separate from infrastructure charges. Runtime defaults and the complete variable list are in [Operations](OPERATIONS.md) and [.env.example](../.env.example).
