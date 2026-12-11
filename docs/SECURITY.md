# Security controls checklist

| Requirement | Where | Status |
|---|---|---|
| Multi-tenant isolation (app layer) | `auth/tenant.ts`, every query filters `organizationId` | ✅ Sprint 0 |
| Postgres RLS | `packages/database/prisma/sql/rls.sql`, `withTenant()` | ✅ Sprint 0 |
| Non-superuser DB role (NOBYPASSRLS) | `infra/postgres/init.sql` | ✅ |
| AES-256-GCM for NID/DOB/phone, key rotation | `apps/api/src/crypto/field-crypto.ts` | ✅ |
| Mandatory 2FA for every account, 30-min idle sessions | Keycloak realm + `principal.ts` (`amr`), `REQUIRE_MFA` | ✅ in production (`REQUIRE_MFA=false` is refused there); off in local dev |
| RBAC deny-by-default | `PermissionsGuard`, `shared/roles.ts` | ✅ |
| Rate limits 60/min user, 10/min token, 30/min verify | named throttlers | ✅ (Redis store in sprint 1) |
| Cross-tenant → 404 | `scopeOf` + RLS + generated test | ✅ |
| Webhook signature verification | `packages/adapters/src/webhooks.ts` | ✅ helper; routes in sprint 2 |
| Mock results never shown as official | `isMock` / `checks.is_mock`, mocks refused in production | ✅ |
| Brute-force lockout, password policy | Keycloak realm | ✅ |
| Append-only, hash-chained audit | trigger + `audit-chain.ts` | ✅ |
| Four-eyes | state machine guard + DB CHECK constraint | ✅ |
| Safe errors / no PII in logs | `SafeExceptionFilter`, ZodPipe, worker logs ids only | ✅ |
| Security headers | helmet (API), `next.config.mjs` (web) | ✅ |
| Secrets never hardcoded | `.env.example` only, config validated at boot | ✅ |
| Dependency + secret scanning | CI: `pnpm audit`, `pip-audit`, gitleaks | ✅ |
| File type by magic bytes, 10 MB cap, ClamAV scan before any use, image re-encoding (metadata stripped; original kept for forensics) | `documents/intake.ts`, worker `malwareScan` | ✅ |
| Signed file URLs ≤ 5 min, issuance audited | `FilesService`, `/v1/files/:signed` | ✅ |
| Retention job (documents N months after outcome, logged) | worker `scheduledTick` | ✅ |
| Relyn staff access logged with a reason | `audit.reason`, `withRelynContext` | ✅ field; UI prompt in sprint 2 |
| CSRF | API uses Bearer tokens only; web session cookie is httpOnly + SameSite=Lax, mutations are Next server actions (origin-checked), logout is POST | ✅ |
| Web sessions | Server-side in Redis, random id cookie, 30-min sliding idle, PKCE + state + nonce | ✅ |
| Field key in KMS / Vault | currently env var | ⏳ before pilot |

**Dev sign-in (`AUTH_MODE=dev`):** local only. The API signs a 12-hour HS256 token for an existing, non-deactivated user after checking the shared dev password; every other check (role, org, active status, permissions, RLS) is unchanged. The API refuses to start with it when `NODE_ENV=production`. Never set it on a shared or internet-facing server.

**2FA proof:** the realm uses a custom browser flow (`validate browser`) where the OTP form is asked for whenever the user has an authenticator set up and carries the AMR reference `otp`; the API rejects any staff token whose `amr` lacks `otp`. Right after first-time authenticator set-up Keycloak issues a token without it, so the web app asks for one more sign-in with the new code. **Before production:** set `REQUIRE_MFA=true` (the API won't start otherwise) and give every account the `CONFIGURE_TOTP` required action; the shipped realm file has it removed from the fictional dev users so local sign-in needs only a password.

**Not production ready.** Do not process real employee data until Sprint 4 security review, pen-test, KMS-backed keys and backups are complete.
