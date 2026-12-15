import type { Prisma } from '@validate/database';
import {
  AI_DECISION_USER_ID, assertTransition, slaDueAt, TransitionError,
  type CaseState, type Outcome, type TransitionContext,
} from '@validate/shared';
import { writeAudit, type AuditMeta } from './audit-writer';
import { getSettings } from './settings';

export class CaseNotFoundError extends Error {}
export class CaseConflictError extends Error {}
export { TransitionError };

export interface TransitionRequest {
  caseId: string;
  to: CaseState;
  actor: TransitionContext['actor'];
  /** set when the transition records a proposal */
  proposal?: { outcome: Outcome; reason: string; note: string };
  /** audit "why" (required for Relyn staff) */
  reason?: string;
  /** AI_DECISION_MODE=auto: the model's decision, recorded as the final outcome */
  aiDecision?: { outcome: 'verified' | 'not_genuine'; confidence: number; note: string };
}

/**
 * The ONLY code path that changes verification_cases.state (API and worker).
 * Loads facts → checks the transition table → optimistic-lock update →
 * recomputes sla_due_at → writes the audit event. Run inside one transaction.
 */
export async function transitionCase(tx: Prisma.TransactionClient, req: TransitionRequest, meta: AuditMeta = {}) {
  const c = await tx.verificationCase.findUnique({
    where: { id: req.caseId },
    include: {
      certificate: { include: { checks: true, subject: true, issuer: true, documents: { orderBy: { uploadedAt: 'desc' }, take: 1 } } },
      evidence: { select: { id: true } },
    },
  });
  if (!c) throw new CaseNotFoundError();

  const latest = (type: 'ai_document' | 'identity' | 'issuer') =>
    c.certificate.checks.filter((k) => k.type === type && k.status !== 'error').sort((a, b) => +b.createdAt - +a.createdAt)[0];
  const ai = latest('ai_document');
  const id = latest('identity');
  const issuer = latest('issuer');
  const lastDoc = c.certificate.documents[0];

  const proposal = req.proposal
    ? { ...req.proposal, proposedBy: req.actor.kind === 'user' ? req.actor.userId : null }
    : c.state === 'OUTCOME_PROPOSED' && c.outcome && c.outcomeReason
      ? { outcome: c.outcome as Outcome, reason: c.outcomeReason, note: c.outcomeNote ?? '', proposedBy: c.proposedBy }
      : undefined;

  const ctx: TransitionContext = {
    actor: req.actor,
    consentRecorded: c.certificate.subject.consentStatus === 'given' && !!c.certificate.subject.consentVersion,
    aiCheck: ai?.status === 'passed' ? 'passed' : ai?.status === 'cleared' ? 'cleared_in_review' : ai?.status === 'flagged' ? 'flagged' : undefined,
    identity: id?.status === 'passed' ? 'matched' : id?.status === 'cleared' ? 'cleared_in_review' : id?.status === 'flagged' ? 'mismatch' : undefined,
    issuerConfirmed: issuer?.status === 'passed',
    hasEvidence: c.evidence.length > 0,
    slaExpired: !!c.slaDueAt && c.slaDueAt <= new Date(),
    documentReuploaded: !!lastDoc && lastDoc.scanStatus === 'clean' && (!ai || lastDoc.uploadedAt > ai.createdAt),
    proposal,
    aiDecision: req.aiDecision,
  };

  const event = assertTransition(c.state as CaseState, req.to, ctx).event; // throws TransitionError

  const settings = await getSettings(tx);
  const now = new Date();
  const data: Prisma.VerificationCaseUpdateManyMutationInput = {
    state: req.to,
    version: { increment: 1 },
    slaDueAt: slaDueAt(req.to, now, { issuerAvgResponseDays: c.certificate.issuer?.avgResponseDays, overrides: settings.slaHours }),
  };
  if (req.to === 'OUTCOME_PROPOSED' && proposal) {
    Object.assign(data, { outcome: proposal.outcome, outcomeReason: proposal.reason, outcomeNote: proposal.note, proposedBy: proposal.proposedBy, approvedBy: null });
  }
  if (req.to === 'FINAL' && req.aiDecision) {
    Object.assign(data, {
      outcome: req.aiDecision.outcome, outcomeReason: 'ai_auto_decision', outcomeNote: req.aiDecision.note.slice(0, 1000),
      proposedBy: null, approvedBy: AI_DECISION_USER_ID, decidedAt: now,
    });
  } else if (req.to === 'FINAL') Object.assign(data, { approvedBy: req.actor.kind === 'user' ? req.actor.userId : null, decidedAt: now });
  if (req.to === 'IN_REVIEW' && c.state === 'OUTCOME_PROPOSED') {
    Object.assign(data, { outcome: null, outcomeReason: null, outcomeNote: null, proposedBy: null }); // rejected proposal (kept in audit)
  }
  if (req.to === 'CONSENT_REFUSED') Object.assign(data, { outcome: 'consent_refused', outcomeReason: 'employee_refused', decidedAt: now });
  if (req.to === 'WITHDRAWN') Object.assign(data, { outcome: 'withdrawn', outcomeReason: 'employee_withdrew', decidedAt: now });

  const updated = await tx.verificationCase.updateMany({ where: { id: c.id, version: c.version }, data });
  if (updated.count !== 1) throw new CaseConflictError('Case was changed by someone else; reload and try again');

  await writeAudit(tx, {
    orgId: c.orgId,
    actorType: req.actor.kind === 'system' ? 'system' : req.actor.role === 'EMPLOYEE' ? 'employee' : 'user',
    actorId: req.actor.kind === 'user' ? req.actor.userId : null,
    action: `case.${event}`,
    entityType: 'verification_case',
    entityId: c.id,
    before: { state: c.state, outcome: c.outcome, outcomeReason: c.outcomeReason },
    after: { state: req.to, outcome: (data.outcome as string | null | undefined) ?? c.outcome, outcomeReason: (data.outcomeReason as string | null | undefined) ?? c.outcomeReason },
    reason: req.reason ?? proposal?.note ?? null,
  }, meta);

  return { id: c.id, orgId: c.orgId, certificateId: c.certificateId, from: c.state as CaseState, state: req.to, event, version: c.version + 1 };
}
