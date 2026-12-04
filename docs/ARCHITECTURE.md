# Architecture

```mermaid
flowchart LR
  Browser --> Next["Next.js control panel"]
  Next --> Fastify["Fastify engine"]
  App["Mini-application backend"] --> Fastify
  Fastify --> PG[("PostgreSQL · ledger, counters and outbox")]
  Fastify --> Router["OpenRouter · opt-in inference"]
  Fastify --> Alsaf["Alsaf source API"]
```

The pilot runs the control panel and gateway on loopback. The same-origin Next.js proxy forwards host-only cookies and a service proof to the gateway. The dashboard has no database connection or provider credential.

PostgreSQL stores login throttles shared across instances and the authoritative key and application status. Each instance keeps a bounded 60-second cache of key IDs indexed by a keyed fingerprint. Admission locks the app row and rechecks the database before every inference. A stale cached key cannot grant access after rotation, revocation or suspension.

A locked budget-period row serializes reservations and UTC daily quota accounting. The same transaction creates a durable outbox job. The gateway records dispatch before requesting inference and persists the generation ID when available. Its own process settles the completed job, and subsequent eligible traffic scans for due work. Settlement uses idempotent updates in PostgreSQL and atomically records known provider cost and clears the reservation. Unknown costs retain their reservations through restarts.

Idle instances perform no periodic database work. A limited recovery batch runs on inference and authenticated analytics traffic. An idle pilot can therefore show pending jobs until it next receives eligible traffic. No external scheduler or cache service is required.
