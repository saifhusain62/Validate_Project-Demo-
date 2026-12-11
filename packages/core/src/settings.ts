import type { Prisma } from '@validate/database';
import type { CaseState } from '@validate/shared';

/** Admin-changeable settings (M10). Stored in `settings`; these are the defaults. */
export interface Settings {
  /** AI score at or above this routes the case to analyst review (M4) */
  aiReviewThreshold: number;
  /** Identity similarity below this goes to review (M5: 85%) */
  nameMatchThreshold: number;
  /** SLA targets in hours per state; ISSUER_PENDING uses the issuer's avg response time when set */
  slaHours: Partial<Record<CaseState, number>>;
  vatPercent: number;
  consentTextVersion: string;
  /** Retention (build plan): documents 12 months after outcome, audit 5 years */
  documentRetentionMonths: number;
}

export const DEFAULT_SETTINGS: Settings = {
  aiReviewThreshold: 60,
  nameMatchThreshold: 0.85,
  slaHours: { AWAITING_CONSENT: 168, AI_CHECK: 1, IDENTITY_CHECK: 1, IN_REVIEW: 48, ISSUER_PENDING: 336, OUTCOME_PROPOSED: 24 },
  vatPercent: 15,
  consentTextVersion: 'v1',
  documentRetentionMonths: 12,
};

export const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS) as Array<keyof Settings>;

export async function getSettings(tx: Pick<Prisma.TransactionClient, 'setting'>): Promise<Settings> {
  const rows = await tx.setting.findMany();
  const out: Settings = { ...DEFAULT_SETTINGS, slaHours: { ...DEFAULT_SETTINGS.slaHours } };
  for (const r of rows) {
    if ((SETTING_KEYS as string[]).includes(r.key)) (out as unknown as Record<string, unknown>)[r.key] = r.value;
  }
  return out;
}
