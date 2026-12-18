import type { Principal } from './principal';

/**
 * Data scope of a request. The organisation ALWAYS comes from the signed-in
 * user's token, never from the URL or body (build plan, "API endpoints").
 * Because every query is filtered by this org (and RLS backs it up), an ID that
 * belongs to another organisation simply isn't found → 404, never 403, so the
 * API does not even confirm that the ID exists.
 */
export type Scope = { kind: 'tenant'; orgId: string } | { kind: 'relyn' };

export function scopeOf(user: Principal): Scope {
  if (user.role === 'ANALYST' || user.role === 'RELYN_ADMIN' || user.role === 'POLICE') return { kind: 'relyn' }; // police: only via /police endpoints
  if (!user.orgId) throw new Error('Customer principal without org'); // unreachable: principalFromClaims guarantees it
  return { kind: 'tenant', orgId: user.orgId };
}

/** Prisma `where` fragment for tenant-owned tables. */
export function orgFilter(scope: Scope): { orgId?: string } {
  return scope.kind === 'tenant' ? { orgId: scope.orgId } : {};
}
