# Getting started — run the whole platform locally

## 1. Prerequisites
- Node.js 22, pnpm 9 (`corepack enable`), Docker Desktop, Python 3.11+ (only for the e2e test)

## 2. First run
```bash
pnpm install
pnpm setup                       # creates/completes .env with fresh random keys
docker compose up -d             # Postgres, Redis, Keycloak, MinIO, ClamAV, mock AI service
pnpm db:reset                    # DEV ONLY: recreates the DB, applies migrations + RLS, seeds demo data
pnpm dev                         # web :3000 · API :4000 (Swagger at /docs) · worker
```
Open **http://localhost:3000** and sign in.

> ClamAV downloads its virus signatures on first start (2–5 minutes). Until it is ready, uploaded files wait in “scanning”. To skip it in development set `MALWARE_SCANNER=dev-eicar` in `.env`.
>
> If Keycloak was started before with an older realm file: `docker compose up -d --force-recreate keycloak`.

## 3. Demo accounts (DEV ONLY — password `Validate#Dev2026`)
| Email | Role | What to try |
|---|---|---|
| hr@padma.example | HR operator | Batches → create → upload CSV (template button) → submit |
| orgadmin@padma.example | Org admin | Organisation (invite users), reports, results CSV, invoices |
| auditor@padma.example | Auditor | Audit log + export, reports (read-only) |
| analyst.one@validate.local | Analyst | Case queue → review, issuer requests, evidence, propose |
| analyst.two@validate.local | Analyst | Approve analyst one's proposals (four-eyes) |
| relyn.admin@validate.local | Relyn admin | Organisations & pricing, issuers, settings, health, billing |

Locally the app uses a **simple sign-in form** on http://localhost:3000 (`AUTH_MODE=dev`): pick a demo email and type `Validate#Dev2026`; Keycloak is not involved. Set `AUTH_MODE=keycloak` to test the real OIDC sign-in. In that mode two-factor is **off** (`REQUIRE_MFA=false` in `.env`, and the dev users have no authenticator set up), so email + password is enough. To test two-factor, set `REQUIRE_MFA=true`; new users then have to scan a QR code with an authenticator app on first sign-in.

## 4. The employee side (no account)
Consent links are sent by the SMS adapter. In development the **mock SMS prints each link in the worker terminal**:
```
[mock-sms] consent_invite link for subject …: http://localhost:3000/c/<token>
```
Open it (try a phone-sized window): Bangla/English consent, confirm details, take/upload a photo of the certificate.

Mock behaviour for testing: an NID ending **0000** fails the identity check; ending **1111** returns a different name (goes to review). AI mock scores are low unless a fraud pattern or duplicate file matches.

## 5. Full flow in one go
`pnpm e2e` (needs `pip install playwright pillow && playwright install chromium`) runs 21 steps across all six roles and leaves screenshots in `/tmp/e2e`.

## 6. Tests
| Command | What |
|---|---|
| `pnpm test` | unit tests (state machine, crypto, audit chain, parsing, routes, navigation…) |
| `pnpm test:integration` | API + real Postgres: RLS and every customer route returns 404 for another org's IDs |
| `cd apps/ai-service && pytest` | AI service contract, auth, SSRF guard |
| `pnpm e2e` | browser end-to-end |
