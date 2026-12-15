/** Fixed outcome values (build plan, "Data model"). */
export const OUTCOMES = ['verified', 'not_genuine', 'unable_to_verify', 'consent_refused', 'withdrawn'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** Outcomes an analyst can propose (the others are set by the employee's action). */
export const PROPOSABLE_OUTCOMES = ['verified', 'not_genuine', 'unable_to_verify'] as const;
export type ProposableOutcome = (typeof PROPOSABLE_OUTCOMES)[number];

/** Each outcome needs a reason code from this fixed list, plus a free-text note. */
export const REASON_CODES = {
  verified: {
    issuer_confirmed: 'Issuer confirmed the certificate details in writing',
    eapostille_match: 'Documented e-Apostille / board record match',
    ai_auto_decision: 'Decided automatically by the AI model (no issuer confirmation)',
  },
  not_genuine: {
    issuer_no_record: 'Issuer has no record of this certificate',
    issuer_details_mismatch: 'Issuer record differs from the certificate (name, result, year)',
    fake_institution: 'Issuing institution does not exist or is not recognised',
    known_forged_template: 'Matches a known forged template, confirmed by the issuer',
    ai_auto_decision: 'Decided automatically by the AI model (no issuer confirmation)',
  },
  unable_to_verify: {
    issuer_no_response: 'Issuer did not respond before the SLA ended',
    issuer_closed: 'Issuing institution has closed; no records available',
    document_unreadable: 'Employee could not provide a readable document',
    identity_unresolved: 'Identity could not be matched to the certificate holder',
  },
  consent_refused: { employee_refused: 'Employee refused consent' },
  withdrawn: { employee_withdrew: 'Employee withdrew consent' },
} as const satisfies Record<Outcome, Record<string, string>>;

export type ReasonCode<O extends Outcome = Outcome> = keyof (typeof REASON_CODES)[O] & string;

export function isValidReason(outcome: Outcome, reason: string): boolean {
  return Object.prototype.hasOwnProperty.call(REASON_CODES[outcome], reason);
}
