// CI / staging / production migration entry point.
// Uses committed migrations when present. Before the first migration is
// committed (run `pnpm db:migrate` locally once → prisma/migrations/), CI falls
// back to `db push` so the pipeline still exercises RLS and integration tests.
const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { execSync } = require('node:child_process');

const run = (cmd) => execSync(cmd, { stdio: 'inherit', env: { ...process.env, DATABASE_URL: process.env.DATABASE_MIGRATION_URL } });
const hasMigrations = existsSync(join(__dirname, '..', 'prisma', 'migrations'));

if (hasMigrations) run('npx prisma migrate deploy');
else if (process.env.NODE_ENV === 'production') throw new Error('No committed migrations; refusing db push in production');
else run('npx prisma db push --skip-generate');

require('./apply-rls.js');
