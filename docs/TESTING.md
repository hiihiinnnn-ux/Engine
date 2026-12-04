# Testing

CI uses PostgreSQL 17 and Redis 7.4 containers with an isolated alsaf_test database on loopback. Fixtures reset that database. The provider fixture never requires an OpenRouter key. The Playwright fixture uses a built dashboard, same-origin proxy, live local Fastify listener and real database/Redis services.

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm db:generate
pnpm db:migrate
pnpm test
pnpm test:integration
pnpm test:performance
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
pnpm audit --audit-level high
```

Set TEST_DATABASE_URL and TEST_REDIS_URL to the isolated loopback services. The migration uses DATABASE_URL and DIRECT_DATABASE_URL. Performance output reports sample counts, p50/p95 timings, and concurrent and settlement durations. Use repeated runs on the same configuration for comparisons.

The integration suite verifies role and key restrictions, refresh rotation, forced password change, account suspension, CSRF, cross-app binding, daily quotas, atomic budgets, missing cost, worker recovery, and synchronization rollback. Browser tests cover localization, narrow layouts, theme persistence, key controls, user management, authorization, and load/error states.

Production verification requires the deployed revision and a dedicated provider account. Use a minimal non-sensitive prompt in Arabic, Iraqi Arabic and English, a streaming request, and provider usage inspection on the authorized testing budget. Verify Alsaf synchronization independently with the deployed upstream contract.
