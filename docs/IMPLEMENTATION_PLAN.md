# Implementation plan — follows "Validate — MVP build plan" (Dec 10, 2026)

MVP release **7 Feb 2027**; Bangladesh Bank deadline **31 Mar 2027**.

| Sprint | Dates | Scope (build plan) | Status |
|---|---|---|---|
| 0 Foundations | 14–20 Dec 2026 | Monorepo, Docker Compose (Postgres, Redis, MinIO, mock AI), CI (lint, types, tests, migrations, staging deploy hook), 2FA sign-in, role + tenant guards, schema v1, audit writer on every mutation, KYC/SMS/email mock adapters | ✅ done |
| 1 Upload and consent | 21 Dec – 3 Jan | M1 invites/users/deactivation, M2 batches + template + CSV/XLSX validation report, issuer seed (all boards + top 50 universities), fuzzy issuer matching, duplicate detection, M3 consent links + bn/en page + camera upload + reminders, field encryption wired into import | ✅ done |
| 2 Automated checks | 4–17 Jan | State machine in use end-to-end, M4 AI wrapper + worker job + threshold setting + re-upload, M5 real KYC adapter + name matching, analyst queue v1, SLA timers; first pilot bank | ✅ code complete (provider contracts pending) |
| 3 Issuers, decisions, reports | 18–31 Jan | M6 issuer requests + templates + bulk letters + fees, M7 proposal/approval UI + evidence, M8 PDF with QR + verify page + batch dashboard + CSV export + versioning | ✅ done |
| 4 MVP release | 1–7 Feb | M9 usage + invoices, M10 admin, audit export, security checklist, production + backups + monitoring | ✅ features done · production hosting, backups, monitoring, pen test pending |
| 5 Scale | 8–21 Feb | k6 load tests, fraud_patterns, pen-test fixes, analyst productivity | fraud patterns + duplicate detection done early; rest pending |
| 6 Deadline readiness | 22 Feb – 7 Mar | Completion report, issuer escalation, Bangla help, phase-2 backlog | |

Note: the state machine, workflow service and `/v1/ops` proposal/approval endpoints were built early (sprint 0) because the guards and four-eyes rule are foundations that every later module depends on.


## Status (11 Dec 2026)
Modules M1–M10 are implemented and pass a 21-step browser end-to-end test across all six roles, plus 41 tenant-isolation integration tests on a real database.
Still outside the code (needs decisions or contracts — see PLAN-ALIGNMENT.md): real KYC and SMS providers, Relyn's AI model, hosting/data residency, KMS for keys, penetration test, load test (k6, sprint 5), lawyer-approved consent text.
