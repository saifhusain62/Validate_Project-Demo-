import { randomUUID } from 'node:crypto';
import type { Prisma } from '@validate/database';
import {
  aad, consentToken, consentTokenHash, getSettings, QUEUES, signFileKey, transitionCase, writeAudit, TransitionError,
} from '@validate/core';
import { CONSENT_LINK_TTL_DAYS, nameSimilarity } from '@validate/shared';
import { type Ctx, SYSTEM, log } from './context';

const TERMINAL = ['FINAL', 'CONSENT_REFUSED', 'WITHDRAWN'];

/** Batch status follows its cases: consenting → processing → completed. */
export async function refreshBatch(tx: Prisma.TransactionClient, caseId: string) {
  const c = await tx.verificationCase.findUnique({ where: { id: caseId }, select: { certificate: { select: { subject: { select: { batchId: true } } } } } });
  const batchId = c?.certificate.subject.batchId;
  if (!batchId) return;
  const b = await tx.batch.findUnique({ where: { id: batchId } });
  if (!b || b.status === 'draft' || b.status === 'completed') return;
  const states = await tx.verificationCase.findMany({ where: { certificate: { subject: { batchId } } }, select: { state: true } });
  const next = states.every((s) => TERMINAL.includes(s.state)) ? 'completed' : states.some((s) => s.state !== 'AWAITING_CONSENT') ? 'processing' : 'consenting';
  if (next !== b.status) {
    await tx.batch.update({ where: { id: b.id }, data: { status: next } });
    await writeAudit(tx, { orgId: b.orgId, actorType: 'system', actorId: null, action: `batch.${next}`, entityType: 'batch', entityId: b.id, before: { status: b.status }, after: { status: next } });
  }
}

export async function createReuploadLink(ctx: Ctx, tx: Prisma.TransactionClient, orgId: string, subjectId: string, reason: string) {
  const linkId = randomUUID();
  await tx.consentLink.create({ data: { id: linkId, orgId, subjectId, purpose: 'reupload', tokenHash: consentTokenHash(consentToken(ctx.cfg.consentLinkSecret, linkId)), expiresAt: new Date(Date.now() + CONSENT_LINK_TTL_DAYS * 86_400_000) } });
  await writeAudit(tx, { orgId, actorType: 'system', actorId: null, action: 'document.reupload_requested', entityType: 'subject', entityId: subjectId, reason });
  return linkId;
}

// ------------------------------------------------------------------ scan

export async function malwareScan(ctx: Ctx, documentId: string) {
  const doc = await ctx.db((tx) => tx.document.findUnique({ where: { id: documentId }, include: { certificate: { include: { case: true } } } }));
  if (!doc || doc.scanStatus !== 'pending') return;
  const { body } = await ctx.storage.get(doc.storageKey);
  const res = await ctx.scanner.scan(body); // throws → retried, then dead-letter
  const follow = await ctx.db(async (tx) => {
    await tx.document.update({ where: { id: doc.id }, data: { scanStatus: res.clean ? 'clean' : 'infected' } });
    await writeAudit(tx, { orgId: doc.orgId, actorType: 'system', actorId: null, action: res.clean ? 'document.scan_clean' : 'document.scan_infected', entityType: 'document', entityId: doc.id, after: { engine: res.engine, signature: res.signature ?? null } });
    const c = doc.certificate.case;
    if (!c || doc.uploadedByType === 'analyst') return null;
    if (!res.clean) {
      if (doc.uploadedByType === 'employee' && !TERMINAL.includes(c.state)) return { reupload: await createReuploadLink(ctx, tx, doc.orgId, doc.certificate.subjectId, 'uploaded file failed the malware scan') };
      return null;
    }
    if (c.state === 'AI_CHECK') return { ai: c.id };
    if (c.state === 'IN_REVIEW') {
      try { await transitionCase(tx, { caseId: c.id, to: 'AI_CHECK', actor: SYSTEM, reason: 'new document uploaded' }); return { ai: c.id }; }
      catch (e) { if (e instanceof TransitionError) return null; throw e; }
    }
    return null;
  });
  if (follow?.ai) await ctx.jobs.add(QUEUES.AI_CHECK, { orgId: doc.orgId, caseId: follow.ai, idempotencyKey: `ai:${follow.ai}:${doc.id}` });
  if (follow?.reupload) await ctx.jobs.add(QUEUES.NOTIFICATION, { orgId: doc.orgId, consentLinkId: follow.reupload, kind: 'reupload_request', idempotencyKey: `notify:reupload:${follow.reupload}` });
  log({ job: 'malware-scan', documentId, clean: res.clean });
}

// -------------------------------------------------------------------- AI

export async function aiCheck(ctx: Ctx, caseId: string) {
  const c = await ctx.db((tx) => tx.verificationCase.findUnique({ where: { id: caseId }, include: { certificate: { include: {
    documents: { where: { scanStatus: 'clean', uploadedByType: { in: ['employee', 'hr_operator'] } }, orderBy: { uploadedAt: 'desc' }, take: 1 },
    checks: { where: { type: 'ai_document' } } } } } }));
  if (!c || c.state !== 'AI_CHECK') return;
  const doc = c.certificate.documents[0];
  if (!doc) { log({ job: 'ai-check', caseId, waiting: 'no clean document yet' }); return; }
  if (c.certificate.checks.some((k) => k.idempotencyKey === `ai:${doc.id}`)) return; // already analysed this document

  const fileUrl = `${ctx.cfg.aiFileBaseUrl}/v1/files/${signFileKey(ctx.cfg.fileUrlSecret, doc.storageKey)}`;
  const started = Date.now();
  const r = await ctx.adapters.ai.analyse({ storageKey: doc.storageKey, fileUrl });

  const next = await ctx.db(async (tx) => {
    const settings = await getSettings(tx);
    const flags = new Set(r.flags);
    // Fraud intelligence: known forged templates and the same file used by another person (hashes only)
    const patterns = await tx.fraudPattern.findMany({ where: { active: true, type: 'template_hash' } });
    if (patterns.some((p) => (p.data as Record<string, unknown>).sha256 === doc.sha256)) flags.add('known_forged_template');
    const dupes = await tx.document.count({ where: { sha256: doc.sha256, certificate: { subjectId: { not: c.certificate.subjectId } } } });
    if (dupes > 0) flags.add('duplicate_document');

    if (r.quality === 'low') {
      await tx.check.create({ data: { orgId: c.orgId, certificateId: c.certificateId, type: 'ai_document', status: 'error', score: null, flags: ['low_image_quality'], provider: r.provider, modelVersion: r.modelVersion, isMock: r.isMock, idempotencyKey: `ai:${doc.id}`, completedAt: new Date() } });
      await writeAudit(tx, { orgId: c.orgId, actorType: 'system', actorId: null, action: 'check.ai_low_quality', entityType: 'verification_case', entityId: c.id });
      return { reupload: await createReuploadLink(ctx, tx, c.orgId, c.certificate.subjectId, 'image quality too low for the AI check') };
    }
    const forced = flags.has('known_forged_template') || flags.has('duplicate_document');
    const flagged = forced || r.score >= settings.aiReviewThreshold;
    const check = await tx.check.create({ data: {
      orgId: c.orgId, certificateId: c.certificateId, type: 'ai_document', status: flagged ? 'flagged' : 'passed', score: r.score, flags: [...flags],
      provider: r.provider, modelVersion: r.modelVersion, isMock: r.isMock, idempotencyKey: `ai:${doc.id}`, completedAt: new Date(),
    } });
    await writeAudit(tx, { orgId: c.orgId, actorType: 'system', actorId: null, action: 'check.ai_completed', entityType: 'check', entityId: check.id, after: { score: r.score, status: check.status, flags: [...flags], modelVersion: r.modelVersion, threshold: settings.aiReviewThreshold } });
    // The AI never decides: it only routes the case to identity check or human review
    await transitionCase(tx, { caseId: c.id, to: flagged ? 'IN_REVIEW' : 'IDENTITY_CHECK', actor: SYSTEM });
    await refreshBatch(tx, c.id);
    return { identity: !flagged };
  });
  if (next.identity) await ctx.jobs.add(QUEUES.IDENTITY_CHECK, { orgId: c.orgId, caseId, idempotencyKey: `identity:${caseId}:${doc.id}` });
  if (next.reupload) await ctx.jobs.add(QUEUES.NOTIFICATION, { orgId: c.orgId, consentLinkId: next.reupload, kind: 'reupload_request', idempotencyKey: `notify:reupload:${next.reupload}` });
  log({ job: 'ai-check', caseId, ms: Date.now() - started, score: r.score });
}

// -------------------------------------------------------------- identity

export async function identityCheck(ctx: Ctx, caseId: string) {
  const c = await ctx.db((tx) => tx.verificationCase.findUnique({ where: { id: caseId }, include: { certificate: { include: { subject: true, issuer: true, checks: { where: { type: 'identity' } } } } } }));
  if (!c) return;
  // Normal path: IDENTITY_CHECK. After an AI flag was cleared in review the case skips straight to
  // ISSUER_PENDING, so the identity check still runs there — recorded, without moving the case.
  const inline = c.state === 'ISSUER_PENDING' && c.certificate.checks.length === 0;
  if (c.state !== 'IDENTITY_CHECK' && !inline) return;
  const s = c.certificate.subject;
  const nid = ctx.crypto.decrypt(s.nidEnc, aad.nid(s.orgId));
  const dob = ctx.crypto.decrypt(s.dobEnc, aad.dob(s.orgId));
  const r = await ctx.adapters.kyc.verifyIdentity({ nid, dob, name: s.fullName });
  await ctx.db(async (tx) => {
    const settings = await getSettings(tx);
    const sim = Math.max(nameSimilarity(s.fullName, r.providerName ?? ''), s.nameBn && r.providerNameBn ? nameSimilarity(s.nameBn, r.providerNameBn) : 0);
    const matched = r.match && sim >= settings.nameMatchThreshold;
    const flags = [...(r.match ? [] : ['nid_dob_no_match']), ...(sim < settings.nameMatchThreshold ? ['name_similarity_below_threshold'] : [])];
    // Store only the provider's reference and the match result — never the full response
    const check = await tx.check.create({ data: {
      orgId: c.orgId, certificateId: c.certificateId, type: 'identity', status: matched ? 'passed' : 'flagged', score: Math.round(sim * 100), flags,
      provider: r.provider, providerRef: r.ref, isMock: r.isMock, idempotencyKey: `identity:${c.id}:${c.version}`, completedAt: new Date(),
    } });
    await writeAudit(tx, { orgId: c.orgId, actorType: 'system', actorId: null, action: 'check.identity_completed', entityType: 'check', entityId: check.id, after: { status: check.status, similarity: check.score, providerRef: r.ref, isMock: r.isMock } });
    if (inline) return;
    await transitionCase(tx, { caseId: c.id, to: matched ? 'ISSUER_PENDING' : 'IN_REVIEW', actor: SYSTEM });
    // Each case needing issuer confirmation gets a request on the issuer's channel (draft until an analyst sends it)
    if (matched && c.certificate.issuerId && c.certificate.issuer) {
      const req = await tx.issuerRequest.create({ data: { orgId: c.orgId, caseId: c.id, issuerId: c.certificate.issuerId, channel: c.certificate.issuer.channel } });
      await writeAudit(tx, { orgId: c.orgId, actorType: 'system', actorId: null, action: 'issuer_request.created', entityType: 'issuer_request', entityId: req.id, after: { channel: req.channel, status: 'draft' } });
    }
    await refreshBatch(tx, c.id);
  });
  log({ job: 'identity-check', caseId });
}
