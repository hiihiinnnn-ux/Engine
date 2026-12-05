# Alsaf AI Engine

Alsaf’s server-to-server AI gateway and control panel for mini applications. The [public zero-cost deployment](docs/DEPLOYMENT.md) serves the gateway and dashboard on one HTTPS origin. The dashboard defaults to Arabic with English and accessible theme controls.

- [Specification](docs/SPECIFICATION.md)
- [Architecture](docs/ARCHITECTURE.md)
- [API reference](docs/API.md)
- [Service Limits developer guide](docs/SERVICE-LIMITS.md)
- [Integration handover](docs/ALSAF-INTEGRATION.md)
- [Zero-cost deployment](docs/DEPLOYMENT.md)
- [Security](docs/SECURITY.md)
- [Testing](docs/TESTING.md)
- [Operations](docs/OPERATIONS.md)

## Run the local pilot

Use Node.js 24, pnpm 10 and PostgreSQL 17. The Compose file starts a disposable loopback PostgreSQL instance. Keep local pilot data in a separate database if you also run the reset-based regression suite.

```sh
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm db:generate
node --import tsx scripts/local-secrets.ts
```

Set DATABASE_URL and DIRECT_DATABASE_URL in the generated .env for the pilot. With Compose, the database endpoint is 127.0.0.1:55439. Use the connection settings for your dedicated pilot database. Neon Free is also supported and automatically suspends idle compute.

Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD privately for the bootstrap command. The administrator changes this password at first login.

```sh
pnpm db:migrate
pnpm admin:bootstrap
pnpm engine
```

In a separate terminal, run pnpm dashboard and open http://localhost:3000. Configure only DASHBOARD_PROXY_SECRET, DASHBOARD_URL and ENGINE_PUBLIC_URL in apps/dashboard/.env.local. Both services default to loopback. The dashboard reads from the engine over the same-origin proxy.

Authentication, administration, synchronization and stored analytics run with billable inference disabled. To enable live inference, follow the dedicated OpenRouter key and spending controls in [Deployment](docs/DEPLOYMENT.md).
