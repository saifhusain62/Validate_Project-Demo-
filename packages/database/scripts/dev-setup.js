// LOCAL DEVELOPMENT ONLY. Brings the local database to a working state without the
// Prisma CLI (which may need to download an engine): applies the committed
// migration SQL files, records them for `prisma migrate`, grants the app role,
// and applies RLS. Called by the API on start when AUTH_MODE=dev and the
// database isn't usable yet; also runnable by hand: `pnpm --filter @validate/database dev-setup`.
const { createHash, randomUUID } = require('node:crypto');
const { existsSync, readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { Client } = require('pg');

const root = join(__dirname, '..', 'prisma');

(async () => {
  if (process.env.NODE_ENV === 'production') throw new Error('dev-setup is for local development only');
  const ownerUrl = process.env.DATABASE_MIGRATION_URL;
  if (!ownerUrl) throw new Error('DATABASE_MIGRATION_URL is required (run `pnpm setup`)');
  const app = new URL(process.env.DATABASE_URL ?? 'postgresql://validate_app@x/validate');
  const appRole = decodeURIComponent(app.username || 'validate_app');
  const appPassword = decodeURIComponent(app.password || 'change-me-app');

  const db = new Client({ connectionString: ownerUrl });
  await db.connect();
  try {
    const q = (sql, params) => db.query(sql, params);
    const ident = (s) => `"${s.replace(/"/g, '""')}"`;

    // 1. App role (no superuser, no RLS bypass)
    const role = await q('select 1 from pg_roles where rolname = $1', [appRole]);
    if (!role.rowCount) await q(`create role ${ident(appRole)} login password '${appPassword.replace(/'/g, "''")}' nosuperuser nobypassrls`);

    // 2. Schema: apply migrations unless they're already recorded
    const migrations = readdirSync(join(root, 'migrations')).filter((d) => existsSync(join(root, 'migrations', d, 'migration.sql'))).sort();
    const hasTable = async (t) => (await q('select to_regclass($1) as t', [`public.${t}`])).rows[0].t !== null;
    const applied = (await hasTable('_prisma_migrations'))
      ? new Set((await q('select migration_name from _prisma_migrations where finished_at is not null and rolled_back_at is null')).rows.map((r) => r.migration_name))
      : new Set();
    const pending = migrations.filter((m) => !applied.has(m));

    if (pending.length && !applied.size) {
      console.log('[dev-setup] Creating the database schema from scratch (local dev data only).');
      await q('drop schema if exists public cascade');
      await q('create schema public');
    }
    if (!(await hasTable('_prisma_migrations'))) {
      await q(`create table "_prisma_migrations" (id varchar(36) primary key, checksum varchar(64) not null, finished_at timestamptz,
        migration_name varchar(255) not null, logs text, rolled_back_at timestamptz, started_at timestamptz not null default now(),
        applied_steps_count integer not null default 0)`);
    }
    for (const m of pending) {
      const sql = readFileSync(join(root, 'migrations', m, 'migration.sql'), 'utf8');
      await q(sql);
      await q('insert into "_prisma_migrations" (id, checksum, finished_at, migration_name, applied_steps_count) values ($1, $2, now(), $3, 1)',
        [randomUUID(), createHash('sha256').update(sql).digest('hex'), m]);
      console.log(`[dev-setup] Applied migration ${m}`);
    }

    // 3. Privileges for the app role (tables are owned by the migration role)
    const r = ident(appRole);
    await q(`grant connect on database ${ident(db.database)} to ${r}`);
    await q(`grant usage on schema public to ${r}`);
    await q(`grant select, insert, update, delete on all tables in schema public to ${r}`);
    await q(`grant usage, select on all sequences in schema public to ${r}`);
    await q(`alter default privileges in schema public grant select, insert, update, delete on tables to ${r}`);
    await q(`alter default privileges in schema public grant usage, select on sequences to ${r}`);

    // 4. Row-level security, append-only audit, immutability and four-eyes constraints
    await q(readFileSync(join(root, 'sql', 'rls.sql'), 'utf8'));
    console.log('[dev-setup] Database schema, privileges and RLS are ready.');
  } finally {
    await db.end();
  }
})().catch((e) => { console.error(`[dev-setup] ${e.message}`); process.exit(1); });
