# Testing

CI runs only on the public repository's standard GitHub-hosted runner. It uploads no artifacts and uses no dependency cache. It uses a PostgreSQL 17 container with an isolated alsaf_test database on loopback. Fixtures reset that database. The provider fixture never requires an OpenRouter key. Playwright uses the production-shaped public Node ingress, built dashboard, internal Fastify listener and a real PostgreSQL database.

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm db:generate
pnpm db:migrate
pnpm test
pnpm test:integration
pnpm test:performance
pnpm test:runtime
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
pnpm audit --audit-level high
node scripts/check-pilot-config.mjs
```

Set TEST_DATABASE_URL to the isolated loopback database. The migration uses DATABASE_URL and DIRECT_DATABASE_URL. Performance output reports sample counts, p50/p95 timings, and concurrent and settlement durations. Use repeated runs on the same configuration for comparisons.

The integration suite verifies role and key restrictions, refresh rotation, forced password change, account suspension, CSRF, cross-app binding, daily quotas, atomic budgets, missing cost, request-driven recovery after restart, cross-instance login throttling, and synchronization rollback. Browser tests cover localization, narrow layouts, theme persistence, key controls, user management, authorization, and load/error states.

Production verification requires the deployed revision and a dedicated provider account. Use a minimal non-sensitive prompt in Arabic, Iraqi Arabic and English, a streaming request, and provider usage inspection on the authorized testing budget. Verify Alsaf synchronization independently with the deployed upstream contract.
