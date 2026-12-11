import type { Principal } from '../auth/principal';

/** Audit actor fields for a signed-in user. */
export const actorOf = (u: Principal) => ({ actorType: 'user' as const, actorId: u.userId ?? null });
export const workflowActor = (u: Principal) => ({ kind: 'user' as const, role: u.role, userId: u.userId! });

/** Cursor page helper: fetch limit+1, return nextCursor. */
export function page<T extends { id: string }>(rows: T[], limit: number) {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  return { items, nextCursor: hasMore ? items[items.length - 1]!.id : null };
}

export const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : String(v);
  // Neutralise spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const toCsv = (header: string[], rows: unknown[][]) => [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
