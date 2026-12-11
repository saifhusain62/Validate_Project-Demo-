import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@validate/database';
import { consentToken, consentTokenHash, JobProducer, QUEUES } from '@validate/core';
import type { ObjectStorage } from '@validate/adapters';
import { CONSENT_LINK_TTL_DAYS } from '@validate/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FilesService } from '../infra/files.service';
import { STORAGE } from '../infra/infra.module';
import type { Principal } from '../auth/principal';
import { actorOf, workflowActor } from '../common/actor';
import { loadConfig } from '../common/config';
import { storeDocument, viewKey } from '../documents/intake';
import { WorkflowService } from './workflow.service';

export interface IssuerRequestUpdate {
  action: 'sent' | 'response' | 'close' | 'follow_up';
  issuerReference?: string; result?: 'confirmed' | 'not_found' | 'mismatch'; note?: string; feePaidBdt?: number; paymentRef?: string;
}

const letterFor = (issuer: { nameEn: string; contact: string | null }, ref: string, rows: Array<{ name: string; level: string; roll?: string | null; reg?: string | null; year: number; result?: string | null }>) => `To: The Controller of Examinations / Registrar
${issuer.nameEn}
${issuer.contact ?? ''}

Subject: Request for verification of academic certificates (Ref: ${ref})

Dear Sir/Madam,

On behalf of our client bank, and with the written consent of each graduate listed below, we request confirmation that the following certificates were issued by your institution with the details shown.

${rows.map((r, i) => `${i + 1}. ${r.name} — ${r.level}, passing year ${r.year}${r.roll ? `, roll ${r.roll}` : ''}${r.reg ? `, registration ${r.reg}` : ''}${r.result ? `, result ${r.result}` : ''}`).join('\n')}

Please reply quoting reference ${ref}. Any applicable verification fee will be paid on receipt of your invoice.

Sincerely,
Verification Desk, Validate (operated by Relyn)
`;

/** Relyn analyst operations (M6 issuer requests, M7 review and decisions). Cross-tenant, always audited with a reason. */
@Injectable()
export class OpsService {
  private readonly cfg = loadConfig();
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly workflow: WorkflowService,
    private readonly files: FilesService,
    private readonly jobs: JobProducer,
    @Inject(STORAGE) private readonly storage: ObjectStorage,
  ) {}

  async detail(u: Principal, id: string) {
    return this.prisma.relyn(async (tx) => {
      const c = await tx.verificationCase.findUnique({
        where: { id },
        include: {
          certificate: { include: {
            issuer: true,
            subject: { select: { id: true, employeeRef: true, fullName: true, nameBn: true, department: true, nidLast4: true, consentStatus: true, consentAt: true, consentVersion: true, orgId: true, organization: { select: { name: true } }, batch: { select: { name: true } } } },
            documents: { orderBy: { uploadedAt: 'desc' } },
            checks: { orderBy: { createdAt: 'desc' } },
          } },
          issuerRequests: { include: { issuer: { select: { nameEn: true, channel: true, avgResponseDays: true, feeBdt: true } } }, orderBy: { createdAt: 'desc' } },
          evidence: { include: { document: true }, orderBy: { createdAt: 'desc' } },
          reports: { orderBy: { version: 'desc' } },
        },
      });
      if (!c) throw new NotFoundException();
      // Viewing a document is logged with who, when and why (security section)
      await this.audit.record(tx, { orgId: c.orgId, ...actorOf(u), action: 'case.viewed', entityType: 'verification_case', entityId: c.id, reason: 'analyst case review' });
      const users = await tx.user.findMany({ where: { id: { in: [c.proposedBy, c.approvedBy, ...c.evidence.map((e) => e.addedBy)].filter(Boolean) as string[] } }, select: { id: true, name: true } });
      const timeline = await tx.auditEvent.findMany({
        where: { entityId: { in: [c.id, c.certificateId, c.certificate.subject.id, ...c.certificate.documents.map((d) => d.id)] } },
        orderBy: { id: 'asc' }, take: 300, select: { id: true, createdAt: true, actorType: true, actorId: true, action: true, before: true, after: true, reason: true },
      });
      return {
        ...c,
        proposedByName: users.find((x) => x.id === c.proposedBy)?.name ?? null,
        approvedByName: users.find((x) => x.id === c.approvedBy)?.name ?? null,
        certificate: { ...c.certificate, documents: c.certificate.documents.map((d) => ({ ...d, viewUrl: d.scanStatus === 'clean' ? this.files.signedUrl(viewKey(d.storageKey, d.mime)) : null })) },
        evidence: c.evidence.map((e) => ({ ...e, addedByName: users.find((x) => x.id === e.addedBy)?.name ?? null, viewUrl: e.document && e.document.scanStatus !== 'infected' ? this.files.signedUrl(viewKey(e.document.storageKey, e.document.mime)) : null })),
        reports: c.reports.map((r) => ({ id: r.id, version: r.version, generatedAt: r.generatedAt, supersededAt: r.supersededAt, verifyToken: r.verifyToken, url: this.files.signedUrl(r.pdfKey) })),
        timeline: timeline.map((t) => ({ ...t, id: t.id.toString() })),
        isMine: c.proposedBy === u.userId,
      };
    });
  }

  /** "Cleared" in review: the analyst accepts the AI flags / name mismatch after looking at the evidence. */
  async clear(u: Principal, id: string, note: string) {
    const r = await this.prisma.relyn(async (tx) => {
      const c = await tx.verificationCase.findUnique({ where: { id }, include: { certificate: { include: { checks: true } } } });
      if (!c) throw new NotFoundException();
      if (c.state !== 'IN_REVIEW') throw new BadRequestException('Case is not in review');
      for (const k of c.certificate.checks.filter((x) => x.status === 'flagged')) {
        await tx.check.update({ where: { id: k.id }, data: { status: 'cleared' } });
        await this.audit.record(tx, { orgId: c.orgId, ...actorOf(u), action: 'check.cleared', entityType: 'check', entityId: k.id, before: { status: 'flagged' }, after: { status: 'cleared' }, reason: note });
      }
      const res = await this.workflow.transition(tx, { caseId: id, to: 'ISSUER_PENDING', actor: workflowActor(u), reason: note });
      return { ...res, needsIdentity: !c.certificate.checks.some((k) => k.type === 'identity') };
    });
    if (r.needsIdentity) await this.jobs.add(QUEUES.IDENTITY_CHECK, { orgId: r.orgId, caseId: id, idempotencyKey: `identity:${id}:after-review` });
    return r;
  }

  /** Ask the employee for a new scan (low quality, suspected tampering, wrong document). */
  async requestReupload(u: Principal, id: string, note: string) {
    const r = await this.prisma.relyn(async (tx) => {
      const c = await tx.verificationCase.findUnique({ where: { id }, include: { certificate: true } });
      if (!c) throw new NotFoundException();
      if (!['IN_REVIEW', 'AI_CHECK'].includes(c.state)) throw new BadRequestException('Re-upload can be requested only during the AI check or review');
      const linkId = randomUUID();
      await tx.consentLink.create({ data: { id: linkId, orgId: c.orgId, subjectId: c.certificate.subjectId, purpose: 'reupload', tokenHash: consentTokenHash(consentToken(this.cfg.consentLinkSecret, linkId)), expiresAt: new Date(Date.now() + CONSENT_LINK_TTL_DAYS * 86_400_000) } });
      await this.audit.record(tx, { orgId: c.orgId, ...actorOf(u), action: 'document.reupload_requested', entityType: 'verification_case', entityId: c.id, reason: note });
      return { orgId: c.orgId, linkId };
    });
    await this.jobs.add(QUEUES.NOTIFICATION, { orgId: r.orgId, consentLinkId: r.linkId, kind: 'reupload_request', idempotencyKey: `notify:reupload:${r.linkId}` });
    return { requested: true };
  }

  async createIssuerRequest(u: Principal, caseId: string, input: { issuerId?: string; channel?: Prisma.IssuerRequestCreateInput['channel'] }) {
    return this.prisma.relyn(async (tx) => {
      const c = await tx.verificationCase.findUnique({ where: { id: caseId }, include: { certificate: true } });
      if (!c) throw new NotFoundException();
      if (c.state !== 'ISSUER_PENDING') throw new BadRequestException('Issuer requests are made while the case is waiting for the issuer');
      const issuerId = input.issuerId ?? c.certificate.issuerId;
      if (!issuerId) throw new BadRequestException('Choose the issuer from the directory first');
      const issuer = await tx.issuer.findUnique({ where: { id: issuerId } });
      if (!issuer) throw new NotFoundException();
      if (!c.certificate.issuerId) {
        await tx.certificate.update({ where: { id: c.certificateId }, data: { issuerId } });
        await this.audit.record(tx, { orgId: c.orgId, ...actorOf(u), action: 'certificate.issuer_matched', entityType: 'certificate', entityId: c.certificateId, before: { issuerId: null }, after: { issuerId }, reason: 'matched by analyst' });
      }
      const req = await tx.issuerRequest.create({ data: { orgId: c.orgId, caseId, issuerId, channel: input.channel ?? issuer.channel } });
      await this.audit.record(tx, { orgId: c.orgId, ...actorOf(u), action: 'issuer_request.created', entityType: 'issuer_request', entityId: req.id, after: { issuerId, channel: req.channel, status: req.status } });
      return req;
    });
  }

  async updateIssuerRequest(u: Principal, id: string, b: IssuerRequestUpdate) {
    return this.prisma.relyn(async (tx) => {
      const r = await tx.issuerRequest.findUnique({ where: { id }, include: { issuer: true, case: true } });
      if (!r) throw new NotFoundException();
      const now = new Date();
      const data: Prisma.IssuerRequestUpdateInput = {};
      if (b.feePaidBdt !== undefined) data.feePaidBdt = b.feePaidBdt;
      if (b.paymentRef !== undefined) data.paymentRef = b.paymentRef;
      if (b.issuerReference !== undefined) data.issuerReference = b.issuerReference;
      if (b.note !== undefined) data.note = b.note;
      if (b.action === 'sent') {
        if (!['draft', 'overdue'].includes(r.status)) throw new BadRequestException('Already sent');
        Object.assign(data, { status: 'sent', sentAt: r.sentAt ?? now, sentBy: u.userId, nextFollowUpAt: new Date(now.getTime() + r.issuer.avgResponseDays * 86_400_000) });
      } else if (b.action === 'follow_up') {
        Object.assign(data, { status: 'sent', followUpCount: { increment: 1 }, nextFollowUpAt: new Date(now.getTime() + r.issuer.avgResponseDays * 86_400_000) });
      } else if (b.action === 'response') {
        if (!b.result) throw new BadRequestException('Record the issuer result');
        Object.assign(data, { status: 'responded', responseAt: now, result: b.result, nextFollowUpAt: null });
        // The issuer's answer becomes a check row (verified needs issuer confirmation)
        await tx.check.create({ data: {
          orgId: r.orgId, certificateId: r.case.certificateId, type: 'issuer', status: b.result === 'confirmed' ? 'passed' : 'failed',
          flags: b.result === 'confirmed' ? [] : [b.result], provider: `issuer:${r.channel}`, providerRef: b.issuerReference ?? r.issuerReference,
          costBdt: b.feePaidBdt ?? r.feePaidBdt, idempotencyKey: `issuer:${r.id}:${now.getTime()}`, completedAt: now,
        } });
      } else if (b.action === 'close') {
        Object.assign(data, { status: 'closed', nextFollowUpAt: null });
      }
      const updated = await tx.issuerRequest.update({ where: { id }, data });
      await this.audit.record(tx, { orgId: r.orgId, ...actorOf(u), action: `issuer_request.${b.action}`, entityType: 'issuer_request', entityId: r.id,
        before: { status: r.status, result: r.result, feePaidBdt: r.feePaidBdt }, after: { status: updated.status, result: updated.result, feePaidBdt: updated.feePaidBdt, issuerReference: updated.issuerReference }, reason: b.note });
      return updated;
    });
  }

  async letter(id: string) {
    return this.prisma.relyn(async (tx) => {
      const r = await tx.issuerRequest.findUnique({ where: { id }, include: { issuer: true, case: { include: { certificate: { include: { subject: true } } } } } });
      if (!r) throw new NotFoundException();
      const cert = r.case.certificate;
      return letterFor(r.issuer, r.id.slice(0, 8).toUpperCase(), [{ name: cert.subject.fullName, level: cert.level, roll: cert.rollNo, reg: cert.registrationNo, year: cert.passingYear, result: cert.result }]);
    });
  }

  /** Bulk mode: cases waiting for an issuer, grouped by issuer, with no request sent yet. */
  issuerQueue() {
    return this.prisma.relyn(async (tx) => {
      const cases = await tx.verificationCase.findMany({
        where: { state: 'ISSUER_PENDING', issuerRequests: { none: { status: { in: ['sent', 'responded', 'overdue'] } } } },
        select: { id: true, certificate: { select: { issuerId: true, issuerRaw: true, issuer: { select: { nameEn: true, channel: true, feeBdt: true, avgResponseDays: true } } } } },
      });
      const groups = new Map<string, { issuerId: string | null; name: string; channel: string | null; feeBdt: number; avgResponseDays: number | null; caseIds: string[] }>();
      for (const c of cases) {
        const key = c.certificate.issuerId ?? `raw:${c.certificate.issuerRaw.toLowerCase()}`;
        const g = groups.get(key) ?? { issuerId: c.certificate.issuerId, name: c.certificate.issuer?.nameEn ?? `${c.certificate.issuerRaw} (not in directory)`, channel: c.certificate.issuer?.channel ?? null, feeBdt: c.certificate.issuer?.feeBdt ?? 0, avgResponseDays: c.certificate.issuer?.avgResponseDays ?? null, caseIds: [] };
        g.caseIds.push(c.id); groups.set(key, g);
      }
      const overdue = await tx.issuerRequest.count({ where: { status: 'overdue' } });
      return { groups: [...groups.values()].sort((a, b) => b.caseIds.length - a.caseIds.length), overdueRequests: overdue };
    });
  }

  /** One letter to an issuer listing many graduates (e.g. 200), marked sent in one go. */
  async bulkLetter(u: Principal, issuerId: string, caseIds: string[], issuerReference?: string) {
    return this.prisma.relyn(async (tx) => {
      const issuer = await tx.issuer.findUnique({ where: { id: issuerId } });
      if (!issuer) throw new NotFoundException();
      const cases = await tx.verificationCase.findMany({ where: { id: { in: caseIds }, state: 'ISSUER_PENDING', certificate: { issuerId } }, include: { certificate: { include: { subject: true } } } });
      if (!cases.length) throw new BadRequestException('No matching cases waiting for this issuer');
      const ref = `BULK-${Date.now().toString(36).toUpperCase()}`;
      const now = new Date();
      for (const c of cases) {
        const req = await tx.issuerRequest.create({ data: { orgId: c.orgId, caseId: c.id, issuerId, channel: issuer.channel, status: 'sent', sentAt: now, sentBy: u.userId, issuerReference: issuerReference ?? ref, nextFollowUpAt: new Date(now.getTime() + issuer.avgResponseDays * 86_400_000) } });
        await this.audit.record(tx, { orgId: c.orgId, ...actorOf(u), action: 'issuer_request.sent', entityType: 'issuer_request', entityId: req.id, after: { status: 'sent', bulkReference: ref } });
      }
      return { reference: ref, count: cases.length, letter: letterFor(issuer, ref, cases.map((c) => ({ name: c.certificate.subject.fullName, level: c.certificate.level, roll: c.certificate.rollNo, reg: c.certificate.registrationNo, year: c.certificate.passingYear, result: c.certificate.result }))) };
    });
  }

  async addEvidence(u: Principal, caseId: string, input: { type: Prisma.EvidenceCreateInput['type']; note?: string; file?: Buffer }) {
    const r = await this.prisma.relyn(async (tx) => {
      const c = await tx.verificationCase.findUnique({ where: { id: caseId } });
      if (!c) throw new NotFoundException();
      if (!input.file && !input.note) throw new BadRequestException('Attach a file or write a note');
      let documentId: string | undefined;
      if (input.file) {
        const d = await storeDocument(this.storage, c.orgId, input.file);
        await tx.document.create({ data: { id: d.id, orgId: c.orgId, certificateId: c.certificateId, storageKey: d.storageKey, sha256: d.sha256, mime: d.mime, pages: d.pages, sizeBytes: d.sizeBytes, uploadedByType: 'analyst', uploadedById: u.userId! } });
        documentId = d.id;
      }
      const e = await tx.evidence.create({ data: { orgId: c.orgId, caseId, type: input.type, documentId, note: input.note, addedBy: u.userId! } });
      await this.audit.record(tx, { orgId: c.orgId, ...actorOf(u), action: 'evidence.added', entityType: 'evidence', entityId: e.id, after: { caseId, type: e.type, documentId: documentId ?? null } });
      return { e, orgId: c.orgId, documentId };
    });
    if (r.documentId) await this.jobs.add(QUEUES.MALWARE_SCAN, { orgId: r.orgId, documentId: r.documentId, kind: 'evidence', idempotencyKey: `scan:${r.documentId}` });
    return r.e;
  }

  async propose(u: Principal, id: string, p: { outcome: 'verified' | 'not_genuine' | 'unable_to_verify'; reason: string; note: string }) {
    return this.prisma.relyn((tx) => this.workflow.transition(tx, { caseId: id, to: 'OUTCOME_PROPOSED', actor: workflowActor(u), proposal: p }));
  }

  async approve(u: Principal, id: string, approve: boolean, note?: string) {
    const r = await this.prisma.relyn((tx) => this.workflow.transition(tx, { caseId: id, to: approve ? 'FINAL' : 'IN_REVIEW', actor: workflowActor(u), reason: note ?? (approve ? 'approved' : 'proposal rejected') }));
    if (approve) await this.jobs.add(QUEUES.PDF_REPORT, { orgId: r.orgId, caseId: r.id, idempotencyKey: `report:${r.id}:v${r.version}` });
    return r;
  }
}
