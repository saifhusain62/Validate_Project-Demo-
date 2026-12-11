import type { PrismaClient, Prisma } from '@prisma/client';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Tenant-scoped transaction. Sets `app.current_org_id` (transaction-local) so
 * Postgres RLS hides every other organisation's rows, even if a query forgets
 * its `where: { orgId }` filter. Application code still filters by orgId too.
 */
export async function withTenant<T>(
  prisma: PrismaClient,
  orgId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  if (!UUID.test(orgId)) throw new Error('Invalid tenant id');
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_org_id', ${orgId}, true)`;
    return fn(tx);
  });
}

/** Cross-tenant transaction for Relyn staff and worker jobs. Callers must audit with a reason. */
export async function withRelynContext<T>(
  prisma: PrismaClient,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.relyn_context', 'on', true)`;
    return fn(tx);
  });
}
