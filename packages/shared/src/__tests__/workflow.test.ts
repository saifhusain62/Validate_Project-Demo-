import { describe, expect, it } from 'vitest';
import { ROLES } from '../roles';
import {
  assertTransition, CASE_STATES, TERMINAL_STATES, TRANSITIONS, TransitionError,
  customerVisibleOutcome, type ActorKind, type TransitionContext,
} from '../workflow';

const analyst = (id: string) => ({ kind: 'user' as const, role: 'ANALYST' as const, userId: id });
const ACTORS: ActorKind[] = [...ROLES, 'SYSTEM'];

describe('state machine: every (from, to) pair', () => {
  // Build plan: "test every pair, including forbidden ones"
  for (const from of CASE_STATES) {
    for (const to of CASE_STATES) {
      const listed = TRANSITIONS.some((r) => r.from === from && r.to === to);
      it(`${from} → ${to} is ${listed ? 'listed' : 'forbidden'}`, () => {
        for (const kind of ACTORS) {
          const actor = kind === 'SYSTEM' ? { kind: 'system' as const } : { kind: 'user' as const, role: kind, userId: 'u' };
          if (!listed) {
            expect(() => assertTransition(from, to, { actor })).toThrow(/Cannot move/);
          } else if (!TRANSITIONS.some((r) => r.from === from && r.to === to && r.by.includes(kind))) {
            expect(() => assertTransition(from, to, { actor })).toThrow(/cannot move/);
          }
        }
      });
    }
  }

  it('terminal states have no exits', () => {
    for (const s of TERMINAL_STATES) expect(TRANSITIONS.filter((r) => r.from === s)).toHaveLength(0);
  });

  it('FINAL is reached by an analyst, or by the system only through an AI decision', () => {
    for (const r of TRANSITIONS.filter((x) => x.to === 'FINAL')) {
      if (r.event === 'ai_decided') expect(r.by).toEqual(['SYSTEM']);
      else expect(r.by).toEqual(['ANALYST']);
    }
  });
});

describe('guards', () => {
  const proposal = (outcome: 'verified' | 'not_genuine' | 'unable_to_verify', reason: string, by = 'a1') =>
    ({ outcome, reason, note: 'Issuer letter ref 2026/88 received', proposedBy: by });

  it('a fake certificate cannot be proposed verified on AI alone', () => {
    const ctx: TransitionContext = { actor: analyst('a1'), aiCheck: 'passed', identity: 'matched', issuerConfirmed: false, proposal: proposal('verified', 'issuer_confirmed') };
    expect(() => assertTransition('ISSUER_PENDING', 'OUTCOME_PROPOSED', ctx)).toThrow(/issuer confirmation/);
  });

  it('verified is allowed with AI cleared, identity matched and issuer confirmation', () => {
    const ctx: TransitionContext = { actor: analyst('a1'), aiCheck: 'cleared_in_review', identity: 'matched', issuerConfirmed: true, proposal: proposal('verified', 'issuer_confirmed') };
    expect(assertTransition('ISSUER_PENDING', 'OUTCOME_PROPOSED', ctx).event).toBe('reply');
  });

  it('not_genuine needs evidence and a valid reason', () => {
    expect(() => assertTransition('ISSUER_PENDING', 'OUTCOME_PROPOSED', { actor: analyst('a1'), proposal: proposal('not_genuine', 'issuer_no_record') })).toThrow(/evidence/);
    expect(() => assertTransition('ISSUER_PENDING', 'OUTCOME_PROPOSED', { actor: analyst('a1'), hasEvidence: true, proposal: proposal('not_genuine', 'issuer_confirmed') })).toThrow(/not valid/);
  });

  it('four-eyes: proposer cannot approve; a second analyst can', () => {
    const p = proposal('not_genuine', 'issuer_no_record', 'a1');
    expect(() => assertTransition('OUTCOME_PROPOSED', 'FINAL', { actor: analyst('a1'), proposal: p })).toThrow(TransitionError);
    expect(assertTransition('OUTCOME_PROPOSED', 'FINAL', { actor: analyst('a2'), proposal: p }).event).toBe('approved');
  });

  it('SLA path proposes only unable_to_verify / issuer_no_response', () => {
    const sys = { kind: 'system' as const };
    expect(() => assertTransition('ISSUER_PENDING', 'OUTCOME_PROPOSED', { actor: sys, slaExpired: true, proposal: proposal('not_genuine', 'issuer_no_record', '') })).toThrow(/SLA path/);
    expect(assertTransition('ISSUER_PENDING', 'OUTCOME_PROPOSED', { actor: sys, slaExpired: true, proposal: { ...proposal('unable_to_verify', 'issuer_no_response'), proposedBy: null } }).event).toBe('sla_ends');
  });

  it('AI flag routes to review, not to an outcome', () => {
    expect(assertTransition('AI_CHECK', 'IN_REVIEW', { actor: { kind: 'system' }, aiCheck: 'flagged' }).event).toBe('flagged');
  });

  it('proposal is hidden from the customer until approved', () => {
    expect(customerVisibleOutcome('OUTCOME_PROPOSED', 'not_genuine')).toBeNull();
    expect(customerVisibleOutcome('FINAL', 'not_genuine')).toBe('not_genuine');
  });
});

describe('AI decisions (AI_DECISION_MODE=auto)', () => {
  const sys = { kind: 'system' as const };
  it('lets the AI reject straight from the AI check', () => {
    expect(assertTransition('AI_CHECK', 'FINAL', { actor: sys, aiDecision: { outcome: 'not_genuine', confidence: 90 } }).event).toBe('ai_decided');
  });
  it('does not let the AI verify before the identity check', () => {
    expect(() => assertTransition('AI_CHECK', 'FINAL', { actor: sys, aiDecision: { outcome: 'verified', confidence: 99 } })).toThrow(/only reject/);
  });
  it('lets the AI verify only with a matched identity', () => {
    expect(assertTransition('IDENTITY_CHECK', 'FINAL', { actor: sys, identity: 'matched', aiDecision: { outcome: 'verified', confidence: 90 } }).event).toBe('ai_decided');
    expect(() => assertTransition('IDENTITY_CHECK', 'FINAL', { actor: sys, identity: 'mismatch', aiDecision: { outcome: 'verified', confidence: 90 } })).toThrow(/matched identity/);
  });
  it('refuses a FINAL without an AI decision from the system', () => {
    expect(() => assertTransition('IDENTITY_CHECK', 'FINAL', { actor: sys, identity: 'matched' })).toThrow();
  });
  it('people cannot use the AI path', () => {
    expect(() => assertTransition('AI_CHECK', 'FINAL', { actor: { kind: 'user', role: 'ANALYST', userId: 'u1' }, aiDecision: { outcome: 'not_genuine', confidence: 90 } })).toThrow();
  });
});
