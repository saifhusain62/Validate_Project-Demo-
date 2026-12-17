import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { unzipSync } from 'fflate';
import type { Prisma } from '@validate/database';
import { aad, FieldCrypto, JobProducer, QUEUES, writeAuditMany, consentTokenHash, consentToken, getSettings, transitionCase } from '@validate/core';
import type { ObjectStorage } from '@validate/adapters';
import { CONSENT_LINK_TTL_DAYS, customerVisibleOutcome, slaDueAt, type CaseState, type Outcome } from '@validate/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { STORAGE } from '../infra/infra.module';
import type { Principal } from '../auth/principal';
import { actorOf, page, toCsv, workflowActor } from '../common/actor';
import { loadConfig } from '../common/config';
import { hashIp, requestContext } from '../common/request-context';
import { readTable, validateRows } from './parse';
import { storeDocument } from '../documents/intake';

@Injectable()
export class BatchesService {
  private readonly cfg = loadConfig();
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly crypto: FieldCrypto,
    private readonly jobs: JobProducer,
    @Inject(STORAGE) private readonly storage: ObjectStorage,
  ) {}

  /** HR operators see only the batches they created; org admins and auditors see all of their org. */
  private visible(u: Principal): Prisma.BatchWhereInput {
    return u.role === 'HR_OPERATOR' ? { orgId: u.orgId!, createdBy: u.userId! } : { orgId: u.orgId! };
  }

  private async load(tx: Prisma.TransactionClient, u: Principal, id: string) {
    const b = await tx.batch.findFirst({ where: { id, ...this.visible(u) } });
    if (!b) throw new NotFoundException();
    return b;
  }

  create(u: Principal, input: { name: string; targetDate?: string }) {
    return this.prisma.tenant(u.orgId!, async (tx) => {
      const b = await tx.batch.create({ data: { orgId: u.orgId!, name: input.name, createdBy: u.userId!, targetDate: input.targetDate ? new Date(input.targetDate) : null } });
      await this.audit.record(tx, { orgId: b.orgId, ...actorOf(u), action: 'batch.created', entityType: 'batch', entityId: b.id, after: { name: b.name, status: b.status } });
      return b;
    });
  }

  list(u: Principal, q: { cursor?: string; limit: number }) {
    return this.prisma.tenant(u.orgId!, async (tx) => {
      const rows = await tx.batch.findMany({
        where: this.visible(u), orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: q.limit + 1,
        ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
        include: { _count: { select: { subjects: true } } },
      });
      return page(rows.map((b) => ({ id: b.id, name: b.name, status: b.status, targetDate: b.targetDate, createdAt: b.createdAt, submittedAt: b.submittedAt, subjects: b._count.subjects })), q.limit);
    });
  }

  get(u: Principal, id: string) {
    return this.prisma.tenant(u.orgId!, async (tx) => {
      const b = await this.load(tx, u, id);
      const cases = await tx.verificationCase.findMany({ where: { orgId: b.orgId, certificate: { subject: { batchId: b.id } } }, select: { state: true, outcome: true, slaDueAt: true } });
      const byState: Record<string, number> = {}, byOutcome: Record<string, number> = {};
      let overdue = 0;
      for (const c of cases) {
        const visible = customerVisibleOutcome(c.state as CaseState, c.outcome as Outcome | null);
        const bucket = visible ? 'completed' : c.state === 'CREATED' ? 'draft' : c.state === 'AWAITING_CONSENT' ? 'awaiting_consent' : 'in_progress';
        byState[bucket] = (byState[bucket] ?? 0) + 1;
        // finer split of "in progress": machine checks running vs waiting for a person
        if (!visible && ['AI_CHECK', 'IDENTITY_CHECK'].includes(c.state)) byState.checking = (byState.checking ?? 0) + 1;
        if (!visible && ['IN_REVIEW', 'ISSUER_PENDING', 'OUTCOME_PROPOSED'].includes(c.state)) byState.needs_review = (byState.needs_review ?? 0) + 1;
        if (visible) byOutcome[visible] = (byOutcome[visible] ?? 0) + 1;
        if (!visible && c.slaDueAt && c.slaDueAt < new Date()) overdue++;
      }
      const subjects = await tx.subject.count({ where: { batchId: b.id } });
      return { ...b, subjects, cases: cases.length, byState, byOutcome, overdue };
    });
  }

  /** Parse + validate + (re)place the draft rows. Valid rows are stored encrypted; the report holds no personal data. */
  async upload(u: Principal, id: string, file: { buffer: Buffer; originalname: string }) {
    await this.prisma.tenant(u.orgId!, (tx) => this.load(tx, u, id)); // access check before touching the file
    const records = await readTable(file.buffer, file.originalname).catch((e: Error) => { throw new BadRequestException(e.message); });
    if (!records.length) throw new BadRequestException('The file has no data rows');
    return this.prisma.tenant(u.orgId!, async (tx) => {
      const b = await this.load(tx, u, id);
      if (b.status !== 'draft') throw new ConflictException('Batch already submitted');
      const orgId = b.orgId;
      const issuers = await tx.issuer.findMany({ where: { active: true }, select: { id: true, nameEn: true, aliases: true } });
      const others = await tx.subject.findMany({ where: { orgId, batchId: { not: b.id } }, select: { nidHash: true } });
      const nidHash = (nid: string) => this.crypto.blindIndex(nid, orgId);
      const v = validateRows(records, issuers, new Set(others.map((o) => o.nidHash)), nidHash);

      // Replace previous draft rows
      await tx.certificate.deleteMany({ where: { subject: { batchId: b.id } } });
      await tx.subject.deleteMany({ where: { batchId: b.id } });

      const subjects: Prisma.SubjectCreateManyInput[] = [];
      const certs: Prisma.CertificateCreateManyInput[] = [];
      for (const r of v.rows) {
        const sid = randomUUID();
        const d = r.data;
        subjects.push({
          id: sid, orgId, batchId: b.id, employeeRef: d.employeeRef, fullName: d.fullName, nameBn: d.nameBn ?? null,
          dobEnc: this.crypto.encrypt(d.dateOfBirth, aad.dob(orgId)), nidEnc: this.crypto.encrypt(d.nid, aad.nid(orgId)),
          nidLast4: d.nid.slice(-4), nidHash: nidHash(d.nid), phoneEnc: this.crypto.encrypt(d.mobile, aad.phone(orgId)),
          email: d.email ?? null, department: d.department ?? null,
        });
        certs.push({
          orgId, subjectId: sid, level: d.certificateLevel, issuerId: r.issuerId, issuerRaw: d.issuer,
          rollNo: d.rollNo ?? null, registrationNo: d.registrationNo ?? null, passingYear: d.passingYear, result: d.result ?? null,
        });
      }
      for (let i = 0; i < subjects.length; i += 1000) await tx.subject.createMany({ data: subjects.slice(i, i + 1000) });
      for (let i = 0; i < certs.length; i += 1000) await tx.certificate.createMany({ data: certs.slice(i, i + 1000) });

      const validation = { fileName: file.originalname.slice(0, 120), uploadedAt: new Date().toISOString(), totalRows: v.totalRows, validRows: v.validRows, errorRows: v.errorRows, warningRows: v.warningRows, errors: v.errors.slice(0, 5000), warnings: v.warnings.slice(0, 5000) };
      await tx.batch.update({ where: { id: b.id }, data: { validation: validation as unknown as Prisma.InputJsonValue } });
      await this.audit.record(tx, { orgId, ...actorOf(u), action: 'batch.uploaded', entityType: 'batch', entityId: b.id, after: { totalRows: v.totalRows, validRows: v.validRows, errorRows: v.errorRows } });
      return { validationId: b.id, ...validation };
    });
  }

  validation(u: Principal, id: string) {
    return this.prisma.tenant(u.orgId!, async (tx) => (await this.load(tx, u, id)).validation ?? null);
  }

  async validationCsv(u: Principal, id: string) {
    const v = (await this.validation(u, id)) as { errors?: Array<Record<string, unknown>>; warnings?: Array<Record<string, unknown>> } | null;
    const rows = [...(v?.errors ?? []).map((e) => ['error', e.row, e.field, e.code, e.message]), ...(v?.warnings ?? []).map((w) => ['warning', w.row, w.field, w.code, w.message])];
    return toCsv(['type', 'row', 'field', 'code', 'message'], rows);
  }

  /** ZIP of scans named by employee ID (e.g. E-1001.jpg). */
  async uploadZip(u: Principal, id: string, zip: Buffer) {
    await this.prisma.tenant(u.orgId!, (tx) => this.load(tx, u, id)); // access check before unzipping
    let entries: Record<string, Uint8Array>;
    try { entries = unzipSync(new Uint8Array(zip), { filter: (f) => !f.name.endsWith('/') && f.originalSize <= 10 * 1024 * 1024 }); }
    catch { throw new BadRequestException('Not a valid ZIP file'); }
    const names = Object.keys(entries).slice(0, 10_000);
    return this.prisma.tenant(u.orgId!, async (tx) => {
      const b = await this.load(tx, u, id);
      const subjects = await tx.subject.findMany({ where: { batchId: b.id }, select: { id: true, employeeRef: true, certificates: { select: { id: true } } } });
      const byRef = new Map(subjects.map((s) => [s.employeeRef.toLowerCase(), s]));
      const result = { attached: 0, unmatched: [] as string[], rejected: [] as string[] };
      const docs: Prisma.DocumentCreateManyInput[] = [];
      for (const name of names) {
        const ref = name.split('/').pop()!.replace(/\.[^.]+$/, '').toLowerCase();
        const s = byRef.get(ref);
        const cert = s?.certificates[0];
        if (!cert) { result.unmatched.push(name.split('/').pop()!.slice(0, 80)); continue; }
        try {
          const d = await storeDocument(this.storage, b.orgId, Buffer.from(entries[name]!));
          docs.push({ id: d.id, orgId: b.orgId, certificateId: cert.id, storageKey: d.storageKey, sha256: d.sha256, mime: d.mime, pages: d.pages, sizeBytes: d.sizeBytes, uploadedByType: 'hr_operator', uploadedById: u.userId! });
          result.attached++;
        } catch { result.rejected.push(name.split('/').pop()!.slice(0, 80)); }
      }
      if (docs.length) await tx.document.createMany({ data: docs });
      await this.audit.record(tx, { orgId: b.orgId, ...actorOf(u), action: 'batch.documents_uploaded', entityType: 'batch', entityId: b.id, after: { attached: result.attached, unmatched: result.unmatched.length, rejected: result.rejected.length } });
      for (const d of docs) await this.jobs.add(QUEUES.MALWARE_SCAN, { orgId: b.orgId, documentId: d.id!, idempotencyKey: `scan:${d.id}` });
      return result;
    });
  }

  /** Lock the batch, open a case per certificate and send consent links (via the worker). */
  async submit(u: Principal, id: string, opts: { consentOnFile?: boolean } = {}) {
    const ctx = requestContext.getStore();
    const created = await this.prisma.tenant(u.orgId!, async (tx) => {
      const b = await this.load(tx, u, id);
      if (b.status !== 'draft') throw new ConflictException('Batch already submitted');
      const certs = await tx.certificate.findMany({ where: { subject: { batchId: b.id } }, select: { id: true, subjectId: true, issuer: { select: { avgResponseDays: true } }, documents: { where: { scanStatus: { in: ['pending', 'clean'] } }, select: { scanStatus: true } } } });
      if (!certs.length) throw new BadRequestException('Upload a file with at least one valid row first');
      const settings = await getSettings(tx);
      const now = new Date();
      const cases = certs.map((c) => ({ id: randomUUID(), orgId: b.orgId, certificateId: c.id, state: 'AWAITING_CONSENT' as const, slaDueAt: slaDueAt('AWAITING_CONSENT', now, { overrides: settings.slaHours }) }));
      // With consent on file, only employees whose scan is missing get a link (to upload it)
      const needLink = opts.consentOnFile ? certs.filter((c) => !c.documents.length) : certs;
      const links = [...new Set(needLink.map((c) => c.subjectId))].map((subjectId) => {
        const linkId = randomUUID();
        return { id: linkId, orgId: b.orgId, subjectId, tokenHash: consentTokenHash(consentToken(this.cfg.consentLinkSecret, linkId)), expiresAt: new Date(now.getTime() + CONSENT_LINK_TTL_DAYS * 86_400_000) };
      });
      for (let i = 0; i < cases.length; i += 1000) await tx.verificationCase.createMany({ data: cases.slice(i, i + 1000) });
      for (let i = 0; i < links.length; i += 1000) await tx.consentLink.createMany({ data: links.slice(i, i + 1000) });
      await tx.batch.update({ where: { id: b.id }, data: { status: 'consenting', submittedAt: now } });
      // One audit event per case transition (CREATED → AWAITING_CONSENT), written in bulk
      await writeAuditMany(tx, [
        { orgId: b.orgId, ...actorOf(u), action: 'batch.submitted', entityType: 'batch', entityId: b.id, before: { status: 'draft' }, after: { status: 'consenting', cases: cases.length } },
        ...cases.map((c) => ({ orgId: b.orgId, ...actorOf(u), action: 'case.batch_submitted', entityType: 'verification_case', entityId: c.id, before: { state: 'CREATED' }, after: { state: 'AWAITING_CONSENT' } })),
      ], { ipHash: hashIp(ctx?.ip, this.cfg.ipHashSalt), userAgent: ctx?.userAgent, requestId: ctx?.requestId });
      if (ctx) ctx.auditWrites++;

      const startAi: string[] = [];
      if (opts.consentOnFile) {
        // HR confirms the bank holds each employee's signed consent: record it and start the checks now
        const subjectIds = [...new Set(certs.map((c) => c.subjectId))];
        await tx.subject.updateMany({ where: { id: { in: subjectIds } }, data: { consentStatus: 'given', consentAt: now, consentVersion: 'hr_attested_v1' } });
        await writeAuditMany(tx, subjectIds.map((sid) => ({ orgId: b.orgId, ...actorOf(u), action: 'consent.on_file_attested', entityType: 'subject', entityId: sid, after: { consentStatus: 'given', consentVersion: 'hr_attested_v1' } })),
          { ipHash: hashIp(ctx?.ip, this.cfg.ipHashSalt), userAgent: ctx?.userAgent, requestId: ctx?.requestId });
        const actor = workflowActor(u);
        for (const [i, c] of cases.entries()) {
          await transitionCase(tx, { caseId: c.id, to: 'AI_CHECK', actor, reason: 'consent on file (confirmed by HR)' });
          if (certs[i]!.documents.some((d) => d.scanStatus === 'clean')) startAi.push(c.id);
        }
        await tx.batch.update({ where: { id: b.id }, data: { status: 'processing' } });
      }
      return { orgId: b.orgId, cases: cases.length, links, startAi };
    });
    for (const l of created.links) {
      await this.jobs.add(QUEUES.NOTIFICATION, { orgId: created.orgId, consentLinkId: l.id, kind: 'consent_invite', idempotencyKey: `notify:invite:${l.id}` });
    }
    // Clean HR scans start the AI check now (consent on file); pending scans start it when their scan finishes.
    // Without consent on file, HR scans wait for each employee's consent.
    for (const caseId of created.startAi) await this.jobs.add(QUEUES.AI_CHECK, { orgId: created.orgId, caseId, idempotencyKey: `ai:${caseId}:consent-on-file` });
    return { cases: created.cases, consentLinksSent: created.links.length, checksStarted: created.startAi.length };
  }

  subjects(u: Principal, id: string, q: { cursor?: string; limit: number; search?: string }) {
    return this.prisma.tenant(u.orgId!, async (tx) => {
      const b = await this.load(tx, u, id);
      const rows = await tx.subject.findMany({
        where: { batchId: b.id, ...(q.search ? { OR: [{ fullName: { contains: q.search, mode: 'insensitive' } }, { employeeRef: { contains: q.search, mode: 'insensitive' } }] } : {}) },
        orderBy: [{ employeeRef: 'asc' }, { id: 'asc' }], take: q.limit + 1, ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
        select: { id: true, employeeRef: true, fullName: true, department: true, nidLast4: true, consentStatus: true,
          consentLinks: { where: { usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' }, take: 1, select: { id: true } },
          certificates: { select: { level: true, issuerRaw: true, passingYear: true, documents: { select: { id: true } }, case: { select: { id: true, state: true, outcome: true, decidedAt: true } },
            checks: { where: { type: 'ai_document', status: { not: 'error' } }, orderBy: { createdAt: 'desc' }, take: 1, select: { status: true, score: true, flags: true, providerRef: true } } } } },
      });
      return page(rows.map((s) => {
        const c = s.certificates[0];
        const outcome = c?.case ? customerVisibleOutcome(c.case.state as CaseState, c.case.outcome as Outcome | null) : null;
        const link = s.consentLinks[0];
        return { id: s.id, employeeRef: s.employeeRef, fullName: s.fullName, department: s.department, nidLast4: s.nidLast4, consentStatus: s.consentStatus,
          consentUrl: link ? `${this.cfg.webUrl}/c/${consentToken(this.cfg.consentLinkSecret, link.id)}` : null,
          certificate: c ? { level: c.level, issuer: c.issuerRaw, passingYear: c.passingYear, documents: c.documents.length } : null,
          caseId: c?.case?.id ?? null, status: outcome ? 'completed' : c?.case ? (c.case.state === 'AWAITING_CONSENT' ? 'awaiting_consent' : ['AI_CHECK', 'IDENTITY_CHECK'].includes(c.case.state) ? 'checking' : 'needs_review') : 'draft',
          ai: aiResult(c?.checks[0]),
          outcome, decidedAt: outcome ? c?.case?.decidedAt : null };
      }), q.limit);
    });
  }

  async exportCsv(u: Principal, id: string) {
    const csv = await this.prisma.tenant(u.orgId!, async (tx) => {
      const b = await this.load(tx, u, id);
      const subjects = await tx.subject.findMany({
        where: { batchId: b.id }, orderBy: { employeeRef: 'asc' },
        select: { employeeRef: true, fullName: true, department: true, nidLast4: true, consentStatus: true,
          certificates: { select: { level: true, issuerRaw: true, passingYear: true, case: { select: { id: true, state: true, outcome: true, outcomeReason: true, decidedAt: true, reports: { where: { supersededAt: null }, select: { id: true, verifyToken: true } } } } } } },
      });
      await this.audit.record(tx, { orgId: b.orgId, ...actorOf(u), action: 'batch.exported', entityType: 'batch', entityId: b.id, after: { rows: subjects.length } });
      return toCsv(
        ['employee_id', 'name', 'department', 'nid_last4', 'certificate_level', 'issuer', 'passing_year', 'consent', 'status', 'outcome', 'reason', 'decided_at', 'report_verify_url'],
        subjects.map((s) => {
          const c = s.certificates[0];
          const o = c?.case ? customerVisibleOutcome(c.case.state as CaseState, c.case.outcome as Outcome | null) : null;
          const rep = c?.case?.reports[0];
          return [s.employeeRef, s.fullName, s.department, s.nidLast4, c?.level, c?.issuerRaw, c?.passingYear, s.consentStatus, o ? 'completed' : 'in_progress', o, o ? c?.case?.outcomeReason : '', o ? c?.case?.decidedAt : '', rep ? `${this.cfg.webUrl}/verify/${rep.verifyToken}` : ''];
        }),
      );
    });
    return csv;
  }
}

/** The AI document check in plain terms for the batch list: what the model concluded and why. */
function aiResult(k?: { status: string; score: number | null; flags: unknown; providerRef: string | null }) {
  if (!k) return null;
  const flags = Array.isArray(k.flags) ? (k.flags as string[]) : [];
  const verdict = [...flags].reverse().find((f) => f.startsWith('ai_verdict_'))?.slice(11)
    ?? (k.status === 'flagged' ? 'suspicious' : 'genuine');
  const confidence = Number(flags.find((f) => f.startsWith('ai_confidence_'))?.slice(14)) || null;
  const signals = flags.filter((f) => ['duplicate_document', 'known_forged_template', 'ai_tampering_signs'].includes(f) || f.startsWith('ai_field_mismatch_'));
  return { verdict, confidence, riskScore: k.score, reason: k.providerRef, signals, flagged: k.status === 'flagged' };
}

