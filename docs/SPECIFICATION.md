# Alsaf AI Engine specification

This sanitized specification reflects Mahmoud A. Sahi’s December 4, 2026 brief and the project’s implementation brief. The original brief contains a service credential and is excluded from the repository.

## Scope and actors

Alsaf mini-application backends call Qwen through a single gateway. The platform operates independently of EL.ai, EL Ideas, and EL Graph. The dashboard uses the supplied Alsaff identity, defaults to Arabic RTL, and supports English and system, light, and dark themes.

| Operation                                                    | Administrator | Developer | Mini application         |
| ------------------------------------------------------------ | ------------- | --------- | ------------------------ |
| Sign in, change own password                                 | Yes           | Yes       | —                        |
| View applications and analytics                              | Yes           | Yes       | —                        |
| Reveal and copy application keys                             | Yes           | Yes       | —                        |
| Generate, rotate, revoke, configure or suspend applications  | Yes           | —         | —                        |
| Synchronize Alsaf applications                               | Yes           | —         | —                        |
| Create, suspend, restore, reset or delete developer accounts | Yes           | —         | —                        |
| Read audit logs and change engine settings                   | Yes           | —         | —                        |
| Call inference                                               | —             | —         | Matching application key |

Accounts use email/password, Argon2id, short access sessions, rotating refresh tokens and immediate server-side account status checks. Registration is private through an administrator and the first administrator is bootstrapped from the CLI. Suspension, deletion and password resets invalidate existing sessions.

## Mini applications

Alsaf supplies identifiers, names, descriptions, logos, statuses and last-update times. Administrators trigger synchronization manually. The engine validates the entire response, serializes sync runs, adds new entries without keys, preserves historical records and disables access for stopped or missing entries. A source update preserves local access decisions and suspended keys require a deliberate administrator rotation. The implementation uses the response envelope and field names confirmed against the authenticated Alsaf endpoint.

Keys use 256 bits of randomness, AES-256-GCM with unique nonces, keyed fingerprints, and per-application versions. The default display is masked. The service audits the reveal and copy controls, rotation and revocation.

## Inference and accounting

The engine serves the exact Qwen model qwen/qwen3.5-flash-02-23 via OpenRouter, with text-only requests, optional SSE streaming, fixed system instructions, and bounded output. API clients supply application and student identifiers. The student identifier is application-asserted. The provider receives message content with privileged instructions and omits the student identifier.

UTC daily application and student limits and a global USD 8 monthly budget apply before dispatch. Atomic reservations secure concurrent admission, and verified provider cost settles reservations through durable jobs. The dashboard warns at 80%. Missing cost remains unresolved and retains capacity. Prompts and outputs are never persisted by the engine.

## Operations and release

The dashboard exposes overview, mini applications, analytics, developers, audit and settings. Availability, tokens, request counts, costs, latency and first-token timings come from services and persisted records. The December 4 zero-cost requirement supersedes the original hosting design. The pilot supports local Node processes and PostgreSQL or Neon Free. The PostgreSQL outbox settles within the gateway and recovers on eligible traffic. CI covers project checks, PostgreSQL integration with provider fixtures, browser flows, dependency and secret scans, and mocked-provider performance. Hosted deployment remains disabled while a verified $0 path is unavailable.
