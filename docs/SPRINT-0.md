# Sprint 0 — Foundations (build plan: 14–20 Dec 2026)

Goal: a deployable skeleton with sign-in and the core schema.

| Build plan item | Where | Status |
|---|---|---|
| Monorepo (pnpm + Turborepo): web, api, worker, shared | `apps/*`, `packages/*` | ✅ |
| Docker Compose: Postgres, Redis, MinIO, mock AI service | `docker-compose.yml` (+ Keycloak, ClamAV) | ✅ |
| CI: lint/type-check, tests, Prisma migrations, staging deploy on merge | `.github/workflows/ci.yml` | ✅ (deploy step waits for the hosting decision) |
| Two-factor sign-in, role guard, tenant guard | Keycloak realm, `apps/api/src/auth/*` | ✅ |
| Prisma schema v1 (+ the rest of the data model) | `packages/database/prisma/schema.prisma`, migration `20261214000000_init` | ✅ |
| Audit event writer used by every mutation | `audit.service.ts` + `AuditRequiredInterceptor` | ✅ |
| KYC, SMS, email providers — mock adapters | `packages/adapters` | ✅ mocks; provider choice is Asif's (Q2, Q5) |

## Run it
```bash
cp .env.example .env              # generate keys with the command inside (skip if .env exists)
pnpm install                      # run again whenever package.json files change
pnpm infra:up                     # Postgres, Redis, Keycloak, MinIO, ClamAV, mock AI
pnpm db:reset                     # DEV ONLY: wipes the local DB, applies migrations + rls.sql
pnpm db:seed
pnpm dev                          # builds packages first, then web :3000 · api :4000 (/docs) · worker
```
Every script reads the root `.env` (API via `node --env-file`, worker via `tsx --env-file`, Prisma via `dotenv-cli`).

The API dev server compiles with `tsc` (`tsc-watch`), not `tsx`: esbuild-based runners drop decorator metadata and NestJS dependency injection breaks (every request returns 500).

## Tests and what they prove
| Command | Proves |
|---|---|
| `pnpm --filter @validate/shared test` (113) | every state pair × actor, AI can't reach an outcome, four-eyes, verified needs issuer confirmation, SLA path, name matching |
| `pnpm --filter @validate/adapters test` (6) | mocks are labelled, mocks refused in production, 5-min URLs, webhook signature/replay |
| `pnpm --filter @validate/api test` (23) | AES-GCM, audit chain + redaction, 2FA/role/org claims, every route declares access |
| `pnpm --filter @validate/web test` (5) | role-based navigation per the plan's role table |
| `cd apps/ai-service && pytest` (6) | `/analyse` contract, token auth, low-quality → re-upload, SSRF guard, no verdict words |
| `pnpm --filter @validate/api test:integration` | needs Postgres: RLS + every customer `{id}` route returns the same as a non-existent ID (404) for another org |

Verified directly in Postgres 16 during the build: the init migration applies cleanly (17 tables); the app role sees 0 rows without a tenant and 0 rows of another org; inserting into another org fails RLS; UPDATE/DELETE on `audit_events` is denied; the four-eyes, final-outcome and `nid_last4` constraints reject bad rows.
