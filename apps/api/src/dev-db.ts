import { execSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Logger } from '@nestjs/common';
import { createPrismaClient, withRelynContext } from '@validate/database';

/**
 * LOCAL DEVELOPMENT ONLY (AUTH_MODE=dev, never in production): if the database has
 * no tables, permissions or demo users yet, set it up once on API start —
 * migrations + RLS + seed, the same steps as `pnpm db:migrate && pnpm db:seed`.
 * Saves new developers from a "permission denied" / empty-database first run.
 */
export async function ensureDevDatabase(): Promise<void> {
  const log = new Logger('DevDatabase');
  const state = await check();
  if (state === 'ready') return;

  const dbPkg = findDatabasePackage();
  if (!dbPkg) { log.warn('packages/database not found — run `pnpm db:reset` in the project root'); return; }
  if (!process.env.DATABASE_MIGRATION_URL) { log.warn('DATABASE_MIGRATION_URL missing in .env — run `pnpm setup`'); return; }

  log.log(`Database ${state} — setting it up for local development (migrations, RLS, demo users)…`);
  const run = (cmd: string) => execSync(cmd, { cwd: dbPkg, stdio: 'inherit', env: process.env });
  try {
    run('node scripts/dev-setup.js'); // migrations + privileges + RLS, without the Prisma CLI
    run('npx tsx prisma/seed.ts');     // issuers, demo organisation, demo users (idempotent)
  } catch {
    log.error('Automatic database set-up failed — see the messages above. Is Docker (postgres) running?');
    return;
  }
  log.log(`Database ready: ${await check()}. Sign in at http://localhost:3000 with a demo account.`);
}

async function check(): Promise<'ready' | 'no-users' | 'not set up' | 'out of date'> {
  const prisma = createPrismaClient();
  try {
    // a migration shipped after the database was created → apply it (and seed any new demo users)
    const dbPkg = findDatabasePackage();
    if (dbPkg) {
      const onDisk = readdirSync(join(dbPkg, 'prisma', 'migrations')).filter((m) => existsSync(join(dbPkg, 'prisma', 'migrations', m, 'migration.sql'))).length;
      const applied = await withRelynContext(prisma, (tx) => tx.$queryRawUnsafe<{ n: number }[]>('select count(*)::int as n from "_prisma_migrations" where finished_at is not null'))
        .then((r) => r[0]?.n ?? 0).catch(() => 0);
      if (applied > 0 && applied < onDisk) return 'out of date';
    }
    const n = await withRelynContext(prisma, (tx) => tx.user.count());
    return n > 0 ? 'ready' : 'no-users';
  } catch {
    return 'not set up';
  } finally {
    await prisma.$disconnect().catch(() => undefined);
  }
}

function findDatabasePackage(): string | null {
  for (let dir = __dirname; dir !== dirname(dir); dir = dirname(dir)) {
    const p = join(dir, 'packages', 'database');
    if (existsSync(join(p, 'scripts', 'migrate-deploy.js'))) return p;
  }
  return null;
}
