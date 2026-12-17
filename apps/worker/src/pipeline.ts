import { randomUUID } from 'node:crypto';
import type { Prisma } from '@validate/database';
import {
  aad, consentToken, consentTokenHash, getSettings, QUEUES, signFileKey, transitionCase, writeAudit, TransitionError,
} from '@validate/core';
import { AI_DECISION_USER_ID, CONSENT_LINK_TTL_DAYS, nameSimilarity } from '@validate/shared';
import type { AiDecision, AiExpectedRecord } from '@validate/adapters';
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
    subject: true, issuer: true,
    documents: { where: { scanStatus: 'clean', uploadedByType: { in: ['employee', 'hr_operator'] } }, orderBy: { uploadedAt: 'desc' }, take: 1 },
    checks: { where: { type: 'ai_document' } } } } } }));
  if (!c || c.state !== 'AI_CHECK') return;
  const doc = c.certificate.documents[0];
  if (!doc) { log({ job: 'ai-check', caseId, waiting: 'no clean document yet' }); return; }
  if (c.certificate.checks.some((k) => k.idempotencyKey === `ai:${doc.id}`)) return; // already analysed this document

  // The AI service (Docker) fetches over AI_FILE_BASE_URL; a local Ollama model is called by this worker,
  // which reaches the API at its own address.
  const fileBase = (process.env.AI_PROVIDER ?? '').toLowerCase() === 'ollama' ? ctx.cfg.apiPublicUrl : ctx.cfg.aiFileBaseUrl;
  const fileUrl = `${fileBase}/v1/files/${signFileKey(ctx.cfg.fileUrlSecret, doc.storageKey)}`;
  const started = Date.now();
  const cert = c.certificate;
  const expected: AiExpectedRecord = {
    name: cert.subject.fullName, level: cert.level, issuer: cert.issuer?.nameEn ?? cert.issuerRaw,
    roll: cert.rollNo, registration: cert.registrationNo, year: cert.passingYear, result: cert.result,
  };
  const r = await ctx.adapters.ai.analyse({ storageKey: doc.storageKey, fileUrl: `${fileUrl}?max=${Number(process.env.AI_IMAGE_MAX_PX ?? 1024) || 1024}`, expected });
  const decision = r.decision ? compareWithRecord(r.decision, expected) : undefined;
  const auto = ctx.cfg.aiDecisionMode === 'auto' && decision ? decision : undefined;
  // Risk score from the final verdict (after comparing with the staff list)
  const score = !decision ? r.score
    : decision.verdict === 'forged' ? Math.max(decision.confidence, 80)
    : decision.verdict === 'genuine' ? Math.max(0, 100 - decision.confidence) : 70;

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
    if (decision) {
      // the final verdict (after comparing with the staff list) replaces the model's own verdict flag
      for (const f of [...flags]) if (f.startsWith('ai_verdict_')) flags.delete(f);
      for (const f of decision.flags) flags.add(f);
      flags.add(`ai_confidence_${decision.confidence}`);
    }
    const min = ctx.cfg.aiAutoMinConfidence;
    // AI_DECISION_MODE=auto: a confident "forged" ends the case; a confident "genuine" whose printed
    // details match the staff list goes on to the identity check and is verified there if that matches too.
    const autoForged = !!auto && auto.verdict === 'forged' && auto.confidence >= min;
    const autoGenuine = !!auto && !forced && auto.verdict === 'genuine' && auto.confidence >= min && auto.fieldsMatch;
    if (autoGenuine) flags.add('ai_auto_genuine');
    const flagged = !autoGenuine && (autoForged || forced || score >= settings.aiReviewThreshold);
    const check = await tx.check.create({ data: {
      orgId: c.orgId, certificateId: c.certificateId, type: 'ai_document', status: flagged ? 'flagged' : 'passed', score: score, flags: [...flags],
      provider: r.provider, providerRef: decision ? decision.reason.slice(0, 500) : null,
      modelVersion: r.modelVersion, isMock: r.isMock, idempotencyKey: `ai:${doc.id}`, completedAt: new Date(),
    } });
    await writeAudit(tx, { orgId: c.orgId, actorType: 'system', actorId: null, action: 'check.ai_completed', entityType: 'check', entityId: check.id, after: {
      score: score, status: check.status, flags: [...flags], modelVersion: r.modelVersion, threshold: settings.aiReviewThreshold,
      ...(decision ? { aiVerdict: decision.verdict, aiConfidence: decision.confidence, fieldsMatch: decision.fieldsMatch, mode: ctx.cfg.aiDecisionMode, ms: decision.ms } : {}),
    } });
    if (autoForged) {
      await transitionCase(tx, { caseId: c.id, to: 'FINAL', actor: SYSTEM, aiDecision: { outcome: 'not_genuine', confidence: auto!.confidence, note: aiNote(r.modelVersion, auto!) } });
      await refreshBatch(tx, c.id);
      return { identity: false, report: true };
    }
    // assist mode (default): the AI only routes the case to identity check or human review
    await transitionCase(tx, { caseId: c.id, to: flagged ? 'IN_REVIEW' : 'IDENTITY_CHECK', actor: SYSTEM });
    await refreshBatch(tx, c.id);
    return { identity: !flagged };
  });
  if (next.identity) await ctx.jobs.add(QUEUES.IDENTITY_CHECK, { orgId: c.orgId, caseId, idempotencyKey: `identity:${caseId}:${doc.id}` });
  if ('report' in next && next.report) await ctx.jobs.add(QUEUES.PDF_REPORT, { orgId: c.orgId, caseId, idempotencyKey: `report:${caseId}:ai` });
  if (next.reupload) await ctx.jobs.add(QUEUES.NOTIFICATION, { orgId: c.orgId, consentLinkId: next.reupload, kind: 'reupload_request', idempotencyKey: `notify:reupload:${next.reupload}` });
  log({ job: 'ai-check', caseId, ms: Date.now() - started, score, ...(decision ? { verdict: decision.verdict, confidence: decision.confidence, fieldsMatch: decision.fieldsMatch, mode: ctx.cfg.aiDecisionMode } : {}) });
}

const digits = (s?: string | null) => (s ?? '').replace(/\D/g, '');
const firstNumber = (s?: string | null) => { const m = (s ?? '').match(/\d+(\.\d+)?/); return m ? Number(m[0]) : NaN; };

/** Compare what the AI model read on the certificate with the staff-list record — in code, not by the model. */
export function compareWithRecord(d: AiDecision, e: AiExpectedRecord): AiDecision & { flags: string[] } {
  const x = d.extracted;
  const mismatches: string[] = [];
  const details: string[] = [];
  let otherPerson = false;
  if (!x.name) mismatches.push('name_not_read');
  else {
    const sim = nameSimilarity(x.name, e.name);
    if (sim < 0.85) { mismatches.push('name'); details.push(`name: list "${e.name}", certificate "${x.name}"`); }
    if (sim < 0.2) otherPerson = true; // not one name word in common
  }
  if (e.roll && digits(x.roll) && digits(x.roll) !== digits(e.roll)) { mismatches.push('roll'); details.push(`roll: list ${e.roll}, certificate ${x.roll}`); }
  if (x.year && firstNumber(x.year) !== e.year) { mismatches.push('year'); details.push(`year: list ${e.year}, certificate ${x.year}`); }
  const er = firstNumber(e.result), xr = firstNumber(x.result);
  if (!Number.isNaN(er) && !Number.isNaN(xr) && Math.abs(er - xr) > 0.01) { mismatches.push('result'); details.push(`result: list ${e.result}, certificate ${x.result}`); }
  const fieldsMatch = mismatches.length === 0;
  let { verdict, confidence, reason } = d;
  const claimMismatch = mismatches.some((m) => ['name', 'roll', 'year', 'result'].includes(m));
  if (verdict !== 'forged' && claimMismatch && d.confidence >= 80 && (otherPerson || mismatches.some((m) => m !== 'name'))) {
    // The model read the certificate clearly, but it says something else than the staff list claims:
    // someone else's certificate, or an inflated/false claim. Counted as fraud.
    verdict = 'forged'; confidence = 80;
    reason = `Certificate does not match the claim (${details.join('; ')}). ${otherPerson ? 'It belongs to another person. ' : ''}${reason}`;
  } else if (verdict === 'genuine' && !fieldsMatch) {
    // Looks real but a detail differs slightly (e.g. a name spelling): a person must look
    verdict = 'unsure'; confidence = Math.min(confidence, 50);
    reason = `Printed details differ from the staff list (${details.join('; ') || mismatches.join(', ')}). ${reason}`;
  }
  return { ...d, verdict, confidence, reason, fieldsMatch, flags: [`ai_verdict_${verdict}`, ...mismatches.map((m) => `ai_field_mismatch_${m}`)] };
}

const aiNote = (model: string, d: AiDecision) => `AI decision by ${model}: ${d.verdict} (${d.confidence}% confident). ${d.reason}`;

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
  const done = await ctx.db(async (tx) => {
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
    if (inline) return { report: false };
    const ai = await tx.check.findFirst({ where: { certificateId: c.certificateId, type: 'ai_document', status: 'passed' }, orderBy: { createdAt: 'desc' } });
    const aiFlags = (ai?.flags as string[] | null) ?? [];
    if (matched && ctx.cfg.aiDecisionMode === 'auto' && ai && aiFlags.includes('ai_auto_genuine')) {
      const confidence = Number(aiFlags.find((f) => f.startsWith('ai_confidence_'))?.slice(14) ?? 0);
      await transitionCase(tx, { caseId: c.id, to: 'FINAL', actor: SYSTEM, aiDecision: {
        outcome: 'verified', confidence,
        note: `AI decision by ${ai.modelVersion}: genuine (${confidence}% confident), printed details match the staff list and the NID check matched. ${ai.providerRef ?? ''}`,
      } });
      await refreshBatch(tx, c.id);
      return { report: true };
    }
    await transitionCase(tx, { caseId: c.id, to: matched ? 'ISSUER_PENDING' : 'IN_REVIEW', actor: SYSTEM });
    // Each case needing issuer confirmation gets a request on the issuer's channel (draft until an analyst sends it)
    if (matched && c.certificate.issuerId && c.certificate.issuer) {
      const req = await tx.issuerRequest.create({ data: { orgId: c.orgId, caseId: c.id, issuerId: c.certificate.issuerId, channel: c.certificate.issuer.channel } });
      await writeAudit(tx, { orgId: c.orgId, actorType: 'system', actorId: null, action: 'issuer_request.created', entityType: 'issuer_request', entityId: req.id, after: { channel: req.channel, status: 'draft' } });
    }
    await refreshBatch(tx, c.id);
    return { report: false };
  });
  if (done?.report) await ctx.jobs.add(QUEUES.PDF_REPORT, { orgId: c.orgId, caseId, idempotencyKey: `report:${caseId}:ai` });
  log({ job: 'identity-check', caseId });
}

// ------------------------------------------------------------ AI recovery

/** After the last retry: record why the AI check failed and hand the case to a person instead of leaving it "checking". */
export async function aiCheckGaveUp(ctx: Ctx, caseId: string, message: string) {
  await ctx.db(async (tx) => {
    const c = await tx.verificationCase.findUnique({ where: { id: caseId }, include: { certificate: { include: { documents: { where: { scanStatus: 'clean' }, orderBy: { uploadedAt: 'desc' }, take: 1 } } } } });
    if (!c || c.state !== 'AI_CHECK') return;
    const doc = c.certificate.documents[0];
    await tx.check.create({ data: {
      orgId: c.orgId, certificateId: c.certificateId, type: 'ai_document', status: 'flagged', score: null, flags: ['ai_check_failed'],
      provider: process.env.AI_PROVIDER ?? 'ai', providerRef: `AI check failed: ${message}`.slice(0, 500), isMock: false,
      idempotencyKey: `ai-failed:${doc?.id ?? c.id}:${Date.now()}`, completedAt: new Date(),
    } });
    await writeAudit(tx, { orgId: c.orgId, actorType: 'system', actorId: null, action: 'check.ai_failed', entityType: 'verification_case', entityId: c.id, reason: message.slice(0, 300) });
    await transitionCase(tx, { caseId: c.id, to: 'IN_REVIEW', actor: SYSTEM, reason: 'AI check failed after retries' });
    await refreshBatch(tx, c.id);
  });
  log({ job: 'ai-check', caseId, gaveUp: true });
}

/** Cases waiting in AI_CHECK with a clean document but no AI result for a while get their check queued again. */
export async function requeueStuckAiChecks(ctx: Ctx, olderThanMs = 2 * 60_000) {
  const stuck = await ctx.db((tx) => tx.verificationCase.findMany({
    where: {
      state: 'AI_CHECK', updatedAt: { lt: new Date(Date.now() - olderThanMs) },
      certificate: { documents: { some: { scanStatus: 'clean' } }, checks: { none: { type: 'ai_document' } } },
    },
    select: { id: true, orgId: true }, take: 200,
  }));
  for (const c of stuck) await ctx.jobs.add(QUEUES.AI_CHECK, { orgId: c.orgId, caseId: c.id, idempotencyKey: `ai:${c.id}:requeue:${Math.floor(Date.now() / 600_000)}` });
  if (stuck.length) log({ job: 'ai-requeue', cases: stuck.length });
}

