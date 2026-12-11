# Validate

AI-assisted certificate verification and fraud-detection platform for banks and financial institutions in Bangladesh.

> **Status: MVP feature-complete (M1–M10), tested end to end.** Not production ready: real KYC/SMS providers, Relyn's AI model, KMS keys, hosting, backups and a penetration test are still required before real employee data.

**Start here → [docs/GETTING-STARTED.md](docs/GETTING-STARTED.md)**

- Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Sprint plan: [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md)
- Security checklist: [docs/SECURITY.md](docs/SECURITY.md)
- Sprint 0 guide (setup + tests): [docs/SPRINT-0.md](docs/SPRINT-0.md)
- Build-plan alignment and open decisions: [docs/PLAN-ALIGNMENT.md](docs/PLAN-ALIGNMENT.md)

```
apps/web          Next.js dashboard (Tailwind, bn/en)
apps/api          NestJS REST API
apps/worker       BullMQ background jobs
apps/ai-service   FastAPI POST /analyse (mock | baseline | Relyn model)
packages/database Prisma schema, RLS SQL
packages/shared   roles, permissions, workflow state machine, reason codes, SLA, validation
packages/adapters KYC / SMS / email / AI / storage / PDF interfaces + mocks, webhook signatures
packages/config   shared TS config
```

Key rule: **AI never declares a certificate genuine or forged.** It produces risk indicators; analysts decide, a second analyst approves, and the issuer's confirmation is the evidence.
# Validate_Project-Demo-
