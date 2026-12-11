# Validate — Architecture

## 1. System overview

```
             ┌──────────────┐  OIDC + PKCE + TOTP   ┌───────────┐
 Browser ───▶│ apps/web     │──────────────────────▶│ Keycloak  │
 (staff,     │ Next.js      │◀──── access token ─────└───────────┘
  employee)  └──────┬───────┘
                    │ HTTPS + Bearer JWT
             ┌──────▼───────┐   withTenant() + RLS   ┌────────────┐
             │ apps/api     │───────────────────────▶│ PostgreSQL │
             │ NestJS       │                        └────────────┘
             │ guards:      │   enqueue (ids only)   ┌────────────┐
             │ throttle→JWT │───────────────────────▶│ Redis      │
             │ →permission  │                        │ BullMQ     │
             └──────┬───────┘                        └─────┬──────┘
                    │ presigned URL (120 s)                │
             ┌──────▼───────┐                        ┌─────▼──────┐  Bearer  ┌──────────────┐
             │ MinIO (S3)   │◀───────────────────────│ apps/worker│─────────▶│ ai-service   │
             │ private      │                        │ ClamAV scan│          │ FastAPI/CV   │
             └──────────────┘                        └────────────┘          └──────────────┘
```

| Service | Responsibility | Never does |
|---|---|---|
| `apps/web` | UI, role-based navigation, Bangla/English | Hold secrets, decide permissions |
| `apps/api` | Auth, RBAC, tenant scoping, workflow, audit | Long jobs (OCR, PDF, mail) |
| `apps/worker` | The ONLY caller of outside services: AI, KYC, SMS, email, PDFs, SLA timers | Accept user traffic |
| `apps/ai-service` | `POST /analyse` → `{score, flags[], model_version}`; no internet, no DB | Store data, issue verdicts |

## 2. Request lifecycle (security order)
1. `requestId` middleware → every log/audit line can be correlated.
2. `helmet` security headers, CORS allow-list.
3. `ThrottlerGuard` — 60/min per user (10/min per consent token, 30/min per IP on the verify page) plus a 300/min per-IP ceiling.
4. `JwtAuthGuard` — RS256 signature via the OIDC provider's JWKS (Keycloak by default), issuer + audience, exactly one of the 5 account roles, `org_id` for customers / none for Relyn staff, **2FA (`amr` contains `otp`) for every account**, then a DB lookup on every request: the user must be `active` (deactivation is immediate).
5. `PermissionsGuard` — **deny by default**; each route declares permissions (`routes.spec.ts` fails CI if one doesn't); permissions live in `@validate/shared/roles.ts`.
6. `scopeOf()` — the organisation comes from the token, never the URL/body. Another org's ID is simply not found → **404**, indistinguishable from a non-existent ID. Relyn staff use the cross-tenant context, audited with a reason.
7. `prisma.tenant(orgId, tx => …)` — sets `app.current_org_id` for the transaction; Postgres RLS blocks cross-tenant rows even if a query forgets the filter.
8. State change + audit record committed **in the same transaction**.
9. `SafeExceptionFilter` — generic errors to client, no stack/SQL/PII.

## 3. Verification workflow (state machine, build plan p.8)

```
CREATED ──batch submitted──▶ AWAITING_CONSENT ──refuses──▶ CONSENT_REFUSED (final)
                                   │ consent given
                                   ▼
                               AI_CHECK ──flagged──▶ IN_REVIEW ◀── rejected proposal
                                   │ passes            │  ▲ re-upload → AI_CHECK
                                   ▼                   │  │
                            IDENTITY_CHECK ──mismatch──┘  │
                                   │ matches       cleared│
                                   ▼                      │
                            ISSUER_PENDING ◀──────────────┘
                                   │ reply (analyst) or SLA ends (system: unable_to_verify / issuer_no_response)
                                   ▼
                            OUTCOME_PROPOSED ──second, different analyst approves──▶ FINAL
                                                                       (verified | not_genuine | unable_to_verify)
Any non-final state ──consent withdrawn──▶ WITHDRAWN
```
Defined once in `packages/shared/src/workflow.ts` as a table of (from, to, allowed actor, guard). Tests cover **all 100 state pairs × 7 actors**, including forbidden ones. Guards:
- `verified` needs AI passed or cleared, identity matched, and issuer confirmation (or documented e-Apostille match) — each a `checks` row.
- `not_genuine` needs a reason code + evidence; every proposal needs a reason code from the fixed list + a note.
- Approval by the proposer is refused in code **and** by the DB constraint `cases_four_eyes`.
- Only an analyst can reach `FINAL`; the system/AI never can. A proposal is hidden from the customer until approved.
- Every transition: optimistic lock, recompute `sla_due_at`, audit event — one transaction (`apps/api/src/ops/workflow.service.ts`).

## 4. Data protection
- **AES-256-GCM** for NID, DOB, phone; random IV; AAD = `table.column:orgId` so ciphertext cannot be moved between rows/tenants; key id embedded for rotation.
- **Blind index** (HMAC-SHA256, org-scoped) for exact NID lookup and duplicate detection without decrypting.
- Documents in a private bucket; uploads go straight to storage via signed URLs (never through the web app); signed URLs expire in 5 minutes; every view is audited. Documents are immutable (DB trigger).
- SHA-256 on every upload + perceptual hash for near-duplicate detection.
- QR codes carry a random token only; public check returns validity/date/hash, no personal data.

## 5. Audit
`audit_events` is append-only (no UPDATE/DELETE grant for the app role + trigger) and hash-chained (`hash = SHA256(prev_hash | record)`), so editing any historical row is detectable with `verifyChain()`. Each event stores actor type/id, action, entity, **before/after (changed fields only, sensitive values redacted)**, reason, hashed IP, user agent and request id. `AuditRequiredInterceptor` fails tests if a mutation writes no audit event.

## 6. Integrations
All external services sit behind interfaces in `packages/adapters` (KYC, SMS, email, AI, storage, PDF, issuer lookup, payment), each with a mock. Mock results carry `isMock`/`checks.is_mock` so they can never be shown as official. `createAdapters()` refuses mocks when `NODE_ENV=production`. Webhooks are verified with HMAC-SHA256 + 5-minute replay window (`verifyWebhook`).

## 7. AI policy
AI returns indicators (ELA hotspots, copy-move, editing-software metadata, OCR mismatches) and a 0-100 risk score used for queue priority only. Outcomes come from analysts with issuer evidence and second-analyst approval. Mock/official/AI results are labelled by `checks.source`.
