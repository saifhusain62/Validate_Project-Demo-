import { createHash } from 'node:crypto';

export interface AuditPayload {
  orgId: string | null;
  actorType: 'user' | 'employee' | 'system' | 'provider';
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  createdAt: string;
}

/** Field names whose VALUES must never reach the audit log. */
const SENSITIVE = /(^|_|[a-z])(nid|dob|dateofbirth|birth|phone|mobile|password|token|secret|enc)($|[A-Z_])/i;

/** Replaces sensitive values with "[redacted]" (the fact that they changed is still recorded). */
export function redact(obj: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!obj) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE.test(k) && k !== 'nidLast4') out[k] = '[redacted]';
    else if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) out[k] = redact(v as Record<string, unknown>);
    else out[k] = v instanceof Date ? v.toISOString() : v;
  }
  return out;
}

/** Keeps only fields that changed, so before/after stay small and readable. */
export function diff(before: Record<string, unknown> | null, after: Record<string, unknown> | null) {
  if (!before || !after) return { before, after };
  const b: Record<string, unknown> = {}, a: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) { b[k] = before[k]; a[k] = after[k]; }
  }
  return { before: b, after: a };
}

const canonical = (v: unknown): string =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`
    : JSON.stringify(v ?? null);

/** hash = SHA256(prevHash | canonical(record)). Changing any past row breaks every later hash. */
export function chainHash(prevHash: string | null, p: AuditPayload): string {
  return createHash('sha256').update(`${prevHash ?? 'GENESIS'}|${canonical(p)}`).digest('hex');
}

/** Returns the index of the first broken row, or -1 if the chain is intact. */
export function verifyChain(rows: Array<{ prevHash: string | null; hash: string; payload: AuditPayload }>): number {
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (i > 0 && r.prevHash !== rows[i - 1]!.hash) return i;
    if (chainHash(r.prevHash, r.payload) !== r.hash) return i;
  }
  return -1;
}
