# Architecture

```mermaid
flowchart LR
  Browser --> Next["Vercel · Next.js control panel"]
  Next --> Fastify["Render · Fastify engine"]
  App["Mini-application backend"] --> Fastify
  Fastify --> PG[("Neon PostgreSQL")]
  Fastify --> KV[("Private Redis")]
  Fastify --> Router["OpenRouter · Qwen"]
  Worker["Render · usage worker"] --> PG
  Worker --> Router
  Fastify --> Alsaf["Alsaf source API"]
```

The browser authenticates against a same-origin Next.js proxy. Its allowlisted control routes forward host-only cookies and a server-side service proof. Application backends call a separate Fastify inference route using individual application keys. The dashboard has no database connection or provider credential.

Redis caches indexed key identity for 60 seconds and enforces shared login limits. Every admission locks the application row before reading active application, key and policy data from PostgreSQL. All key and application changes take an exclusive application row lock and clear affected cache entries. An invalidation failure or a stale cache entry cannot grant access.

A locked budget-period row serializes admission. The same transaction counts UTC daily activity, checks concurrency, and creates a durable job with its associated reservation. Each job moves through RESERVED, DISPATCHED, READY, PENDING or SETTLED. The engine writes DISPATCHED before contacting the provider and records a generation ID as soon as it is available. The worker accumulates one usage record per request and applies the provider charge and releases its reservation in a single transaction. An expired job that never reached DISPATCHED is safe to release. Dispatched requests with uncertain cost keep their reservation and are retried only for metadata reconciliation.

The worker polls PostgreSQL and updates its heartbeat. Redis is external to financial state, so Redis restarts cannot clear reservations or financial counters. HTTPS pooled provider connections are shared across requests. The first-token timer starts at gateway handling and the admission timer measures gateway processing separately. Provider routing and time to first token outside the local fixture remain to be measured after deployment.
