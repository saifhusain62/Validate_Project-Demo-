import type { CaseState } from './workflow';

/**
 * Default SLA per state, in hours. Every transition recomputes sla_due_at.
 * Relyn admin can override these in settings (M10) without a deploy.
 * ISSUER_PENDING uses the issuer's avg_response_days instead when known.
 */
export const DEFAULT_SLA_HOURS: Partial<Record<CaseState, number>> = {
  AWAITING_CONSENT: 7 * 24, // consent link lifetime
  AI_CHECK: 1,
  IDENTITY_CHECK: 1,
  IN_REVIEW: 48,
  ISSUER_PENDING: 14 * 24,
  OUTCOME_PROPOSED: 24,
};

export function slaDueAt(state: CaseState, now: Date, opts: { issuerAvgResponseDays?: number; overrides?: Partial<Record<CaseState, number>> } = {}): Date | null {
  const hours = state === 'ISSUER_PENDING' && opts.issuerAvgResponseDays
    ? opts.issuerAvgResponseDays * 24
    : opts.overrides?.[state] ?? DEFAULT_SLA_HOURS[state];
  return hours === undefined ? null : new Date(now.getTime() + hours * 3_600_000);
}
