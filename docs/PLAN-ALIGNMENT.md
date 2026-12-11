# Build plan alignment and decisions

What changed when the code was aligned to the MVP build plan PDF, and the decisions taken where the plan and the original brief differed.

| Topic | Build plan says | Implemented | Note |
|---|---|---|---|
| Roles | 6: Org admin, HR operator, Auditor, Employee, Analyst, Relyn admin | Same 6. Employee has no account (token links). | The earlier "Senior Analyst" role is gone: any analyst may approve **another** analyst's proposal (four-eyes). |
| Auth provider | Clerk, but open question 4 asks "Clerk or self-hosted?" | **Keycloak** (self-hosted, free) behind generic `AUTH_ISSUER/AUDIENCE/JWKS_URI` | Answers the on-premise concern in Q4 and keeps the free/open-source rule. Switching to Clerk = change 3 env values + claim mapping in `principal.ts`. **Decision needed from Asif.** |
| Cross-tenant IDs | 404, not 403 | 404 (query scoped by token org + RLS) | Generated test from openapi.json checks every route. |
| State machine | page 8 diagram | Exactly that, single transition table | Withdrawn allowed from every non-final state. |
| Outcomes | verified, not_genuine, unable_to_verify, consent_refused, withdrawn + fixed reason codes | Same; reason codes in `shared/reason-codes.ts` | Reason list is a draft: confirm with the pilot bank's compliance team. |
| Tables | 16 core + fraud_patterns | 17 (the extra `decisions` table was removed; proposal fields live on `verification_cases`, history in the audit log) | Added only: `subjects.nid_hash` (duplicate NID check), `checks.is_mock`, `checks.idempotency_key`, `issuers.aliases`. |
| Signed URLs | 5 minutes | 300 s cap | |
| Rate limits | 60/min user, 10/min token, 30/min verify | Implemented as named throttlers | Redis-backed store in sprint 1. |
| Job retries | 3 + dead-letter | 3 attempts, exponential backoff, `dead-letter` queue | |
| AI service | Relyn's existing model, `/analyse` | `/analyse` with `AI_MODE=mock|baseline|relyn` | `relyn` mode returns 501 until the model is plugged in (open question 3). |
| Sessions | 30 min idle | Keycloak `ssoSessionIdleTimeout=1800`, access token 5 min | |
| Field encryption key | managed key service | env var key ring (dev) | Move to KMS / Vault before real data. |

## Open questions that block later work
1. Hosting / data residency (Q1) — CI has a provider-neutral staging deploy placeholder.
2. KYC provider (Q2) and SMS gateway (Q5) — mocks in place; `createAdapters()` refuses mocks in production.
3. Relyn AI model input format and accuracy (Q3).
4. Clerk vs Keycloak (Q4) — see above.
