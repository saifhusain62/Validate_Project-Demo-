import type { Role } from './roles';
import { isValidReason, type Outcome } from './reason-codes';

/**
 * verification_cases state machine (build plan, page 8).
 * "No certificate reaches an outcome without every check or a review."
 */
export const CASE_STATES = [
  'CREATED', 'AWAITING_CONSENT', 'AI_CHECK', 'IDENTITY_CHECK', 'IN_REVIEW',
  'ISSUER_PENDING', 'OUTCOME_PROPOSED', 'FINAL', 'CONSENT_REFUSED', 'WITHDRAWN',
] as const;
export type CaseState = (typeof CASE_STATES)[number];
export const TERMINAL_STATES: readonly CaseState[] = ['FINAL', 'CONSENT_REFUSED', 'WITHDRAWN'];

/** Who performs a transition. SYSTEM = worker jobs (AI result, identity result, SLA timer). */
export type ActorKind = Role | 'SYSTEM';
export type Actor = { kind: 'user'; role: Role; userId: string } | { kind: 'system' };

/** Facts a guard needs. The service layer loads them from the database. */
export interface TransitionContext {
  actor: Actor;
  consentRecorded?: boolean;
  aiCheck?: 'passed' | 'flagged' | 'cleared_in_review';
  identity?: 'matched' | 'mismatch' | 'cleared_in_review';
  issuerConfirmed?: boolean; // issuer confirmation or documented e-Apostille match (a checks row)
  hasEvidence?: boolean;
  slaExpired?: boolean;
  documentReuploaded?: boolean;
  proposal?: { outcome: Outcome; reason: string; note: string; proposedBy: string | null };
  /** AI_DECISION_MODE=auto: the AI model's own final decision */
  aiDecision?: { outcome: 'verified' | 'not_genuine'; confidence: number };
}

/** Fixed user id recorded as the approver of AI decisions (see AI_DECISION_MODE). */
export const AI_DECISION_USER_ID = '00000000-0000-4000-8000-0000000000a1';

export interface TransitionRule {
  from: CaseState;
  to: CaseState;
  event: string;
  by: ActorKind[];
  guard?: (c: TransitionContext) => string | null;
}

const userId = (c: TransitionContext) => (c.actor.kind === 'user' ? c.actor.userId : null);

function proposalGuard(c: TransitionContext): string | null {
  const p = c.proposal;
  if (!p) return 'A proposal needs an outcome, reason code and note';
  if (!['verified', 'not_genuine', 'unable_to_verify'].includes(p.outcome)) return 'Outcome cannot be proposed';
  if (!isValidReason(p.outcome, p.reason)) return `Reason "${p.reason}" is not valid for ${p.outcome}`;
  if (p.note.trim().length < 10) return 'A free-text note is required';
  if (p.outcome === 'not_genuine' && !c.hasEvidence) return 'not_genuine needs evidence attached';
  if (p.outcome === 'verified') {
    const aiOk = c.aiCheck === 'passed' || c.aiCheck === 'cleared_in_review';
    const idOk = c.identity === 'matched' || c.identity === 'cleared_in_review';
    if (!aiOk) return 'verified needs the AI check passed or cleared in review';
    if (!idOk) return 'verified needs a matched identity';
    if (!c.issuerConfirmed) return 'verified needs issuer confirmation or a documented e-Apostille match';
  }
  return null;
}

/** The single transition table: (from, to, allowed actor, guard). Anything not listed is rejected. */
export const TRANSITIONS: readonly TransitionRule[] = [
  { from: 'CREATED', to: 'AWAITING_CONSENT', event: 'batch_submitted', by: ['HR_OPERATOR', 'SYSTEM'] },

  { from: 'AWAITING_CONSENT', to: 'AI_CHECK', event: 'consent_given', by: ['EMPLOYEE'],
    guard: (c) => (c.consentRecorded ? null : 'Consent record (text version, time, IP, user agent) missing') },
  { from: 'AWAITING_CONSENT', to: 'CONSENT_REFUSED', event: 'refuses', by: ['EMPLOYEE'] },
  // The bank already holds the employee's written consent (HR confirms it at submit): checks start at once
  { from: 'AWAITING_CONSENT', to: 'AI_CHECK', event: 'consent_on_file', by: ['HR_OPERATOR', 'ORG_ADMIN'],
    guard: (c) => (c.consentRecorded ? null : 'Consent record missing') },

  { from: 'AI_CHECK', to: 'IDENTITY_CHECK', event: 'passes', by: ['SYSTEM'],
    guard: (c) => (c.aiCheck === 'passed' ? null : 'AI check has not passed') },
  { from: 'AI_CHECK', to: 'IN_REVIEW', event: 'flagged', by: ['SYSTEM'],
    guard: (c) => (c.aiCheck === 'flagged' ? null : 'AI check is not flagged') },

  { from: 'IDENTITY_CHECK', to: 'ISSUER_PENDING', event: 'matches', by: ['SYSTEM'],
    guard: (c) => (c.identity === 'matched' ? null : 'Identity not matched') },
  { from: 'IDENTITY_CHECK', to: 'IN_REVIEW', event: 'mismatch', by: ['SYSTEM'],
    guard: (c) => (c.identity === 'mismatch' ? null : 'Identity is not a mismatch') },

  // AI_DECISION_MODE=auto: the AI model decides on its own when it is confident enough.
  // forged → straight to FINAL; genuine → only after the identity check also matched.
  { from: 'AI_CHECK', to: 'FINAL', event: 'ai_decided', by: ['SYSTEM'],
    guard: (c) => (c.aiDecision?.outcome === 'not_genuine' ? null : 'AI can only reject at this step') },
  { from: 'IDENTITY_CHECK', to: 'FINAL', event: 'ai_decided', by: ['SYSTEM'],
    guard: (c) => {
      if (!c.aiDecision) return 'No AI decision';
      if (c.aiDecision.outcome === 'verified' && c.identity !== 'matched') return 'AI cannot verify without a matched identity';
      return null;
    } },

  { from: 'IN_REVIEW', to: 'ISSUER_PENDING', event: 'cleared', by: ['ANALYST'] },
  // "Can ask the employee to re-upload": a new document re-runs the AI check
  { from: 'IN_REVIEW', to: 'AI_CHECK', event: 'reupload_received', by: ['SYSTEM'],
    guard: (c) => (c.documentReuploaded ? null : 'No new document uploaded') },

  { from: 'ISSUER_PENDING', to: 'OUTCOME_PROPOSED', event: 'reply', by: ['ANALYST'], guard: proposalGuard },
  // "SLA ends": the system proposes unable_to_verify / issuer_no_response — still needs a second analyst
  { from: 'ISSUER_PENDING', to: 'OUTCOME_PROPOSED', event: 'sla_ends', by: ['SYSTEM'],
    guard: (c) => {
      if (!c.slaExpired) return 'SLA has not ended';
      if (c.proposal?.outcome !== 'unable_to_verify' || c.proposal.reason !== 'issuer_no_response') {
        return 'SLA path may only propose unable_to_verify / issuer_no_response';
      }
      return null;
    } },

  // Four-eyes: approver must be a different analyst from the proposer
  { from: 'OUTCOME_PROPOSED', to: 'FINAL', event: 'approved', by: ['ANALYST'],
    guard: (c) => {
      const me = userId(c);
      if (!me) return 'Only a person can approve';
      if (!c.proposal) return 'No proposal to approve';
      if (c.proposal.proposedBy === me) return 'Four-eyes rule: an analyst cannot approve their own proposal';
      return null;
    } },
  // "A rejected proposal also returns here"
  { from: 'OUTCOME_PROPOSED', to: 'IN_REVIEW', event: 'proposal_rejected', by: ['ANALYST'],
    guard: (c) => (c.proposal?.proposedBy === userId(c) ? 'Proposer cannot reject their own proposal' : null) },

  // "Withdrawn — from any state, if consent is withdrawn" (any state that is not already final)
  ...(CASE_STATES.filter((s) => !TERMINAL_STATES.includes(s) && s !== 'CREATED') as CaseState[]).map(
    (from): TransitionRule => ({ from, to: 'WITHDRAWN', event: 'consent_withdrawn', by: ['EMPLOYEE'] }),
  ),
];

export class TransitionError extends Error {
  constructor(public readonly code: 'INVALID_TRANSITION' | 'FORBIDDEN_ACTOR' | 'GUARD_FAILED', message: string) {
    super(message);
  }
}

/** Validates a transition and returns the matched rule (its event name goes into the audit log). */
export function assertTransition(from: CaseState, to: CaseState, ctx: TransitionContext): TransitionRule {
  const candidates = TRANSITIONS.filter((r) => r.from === from && r.to === to);
  if (!candidates.length) throw new TransitionError('INVALID_TRANSITION', `Cannot move case from ${from} to ${to}`);
  const actor: ActorKind = ctx.actor.kind === 'system' ? 'SYSTEM' : ctx.actor.role;
  const allowed = candidates.filter((r) => r.by.includes(actor));
  if (!allowed.length) throw new TransitionError('FORBIDDEN_ACTOR', `${actor} cannot move a case from ${from} to ${to}`);
  let lastError = '';
  for (const rule of allowed) {
    const err = rule.guard?.(ctx) ?? null;
    if (!err) return rule;
    lastError = err;
  }
  throw new TransitionError('GUARD_FAILED', lastError);
}

export function allowedNextStates(from: CaseState): CaseState[] {
  return [...new Set(TRANSITIONS.filter((r) => r.from === from).map((r) => r.to))];
}

/** Outcome that becomes visible to the customer. A proposal is never shown before approval. */
export function customerVisibleOutcome(state: CaseState, outcome: Outcome | null): Outcome | null {
  if (state === 'CONSENT_REFUSED') return 'consent_refused';
  if (state === 'WITHDRAWN') return 'withdrawn';
  return state === 'FINAL' ? outcome : null;
}
