# Alsaf AI Engine

Alsaf’s server-to-server AI gateway and control panel for mini applications. The project uses its own accounts, keys, PostgreSQL database, Redis datastore, provider credentials, and inference budget.

- [Specification](docs/SPECIFICATION.md)
- [Architecture](docs/ARCHITECTURE.md)
- [API reference](docs/API.md)
- [Integration handover](docs/ALSAF-INTEGRATION.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Security](docs/SECURITY.md)
- [Testing](docs/TESTING.md)
- [Operations](docs/OPERATIONS.md)

## Local development

Use Node.js 24, pnpm 10, a dedicated PostgreSQL 17 database and Redis 7.4. The Compose file provides isolated loopback services for development and tests.

```sh
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm db:generate
node --import tsx scripts/local-secrets.ts
```

Copy the variable names you need from .env.example into the generated .env. For Compose, use PostgreSQL at 127.0.0.1:55439 with user and database alsaf_test, and Redis at 127.0.0.1:56389. Set DATABASE_URL and DIRECT_DATABASE_URL for the isolated PostgreSQL instance. OpenRouter and Alsaf credentials are only needed for those live integrations.

Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD privately for one invocation of the bootstrap command. The administrator changes this password on first sign-in.

```sh
pnpm db:migrate
pnpm admin:bootstrap
pnpm engine
pnpm worker
```

Start the engine and worker in separate terminals. Give the dashboard server the same DASHBOARD_PROXY_SECRET and DASHBOARD_URL as the engine, plus ENGINE_PUBLIC_URL. For example, use an ignored apps/dashboard/.env.local containing only those three entries. Run pnpm dashboard and open http://localhost:3000.

The public API is on port 4100 during local development. The dashboard never receives the inference-provider key.
