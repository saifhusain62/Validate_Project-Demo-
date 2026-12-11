import { BadRequestException, GoneException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@validate/database';
import { consentTokenHash, JobProducer, QUEUES, getSettings } from '@validate/core';
import type { ObjectStorage } from '@validate/adapters';
import { CONSENT_TEXT, CURRENT_CONSENT_VERSION, OUTCOME_LABELS, customerVisibleOutcome, type CaseState, type Outcome } from '@validate/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { WorkflowService } from '../ops/workflow.service';
import { STORAGE } from '../infra/infra.module';
import { loadConfig } from '../common/config';
import { hashIp, requestContext } from '../common/request-context';
import { storeDocument } from '../documents/intake';

const employee = (subjectId: string) => ({ kind: 'user' as const, role: 'EMPLOYEE' as const, userId: subjectId });

/**
 * Employee consent and upload by one-time link (M3). No account, no password.
 * The token is only ever compared by hash. All work runs in the subject's org
 * context so RLS still applies.
 */
@Injectable()
export class ConsentService {
  private readonly salt = loadConfig().ipHashSalt;
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly workflow: WorkflowService,
    private readonly jobs: JobProducer,
    @Inject(STORAGE) private readonly storage: ObjectStorage,
  ) {}

  /** Resolve the link (relyn context only to find its org), then continue inside the tenant. */
  private async resolve(token: string) {
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw new NotFoundException();
    const link = await this.prisma.relyn((tx) => tx.consentLink.findUnique({ where: { tokenHash: consentTokenHash(token) } }));
    if (!link) throw new NotFoundException();
    if (link.expiresAt < new Date()) throw new GoneException('This link has expired. Please ask your HR team for a new one.');
    return link;
  }

  private async loadSubject(tx: Prisma.TransactionClient, subjectId: string) {
    const s = await tx.subject.findUnique({
      where: { id: subjectId },
      include: {
        organization: { select: { name: true } },
        certificates: { include: { issuer: { select: { nameEn: true, nameBn: true } }, documents: { select: { id: true, scanStatus: true, uploadedAt: true }, orderBy: { uploadedAt: 'desc' } }, case: true } },
      },
    });
    if (!s) throw new NotFoundException();
    return s;
  }

  async view(token: string) {
    const link = await this.resolve(token);
    return this.prisma.tenant(link.orgId, async (tx) => {
      const s = await this.loadSubject(tx, link.subjectId);
      const c = s.certificates[0];
      const state = c?.case?.state as CaseState | undefined;
      const outcome = c?.case ? customerVisibleOutcome(state!, c.case.outcome as Outcome | null) : null;
      const step =
        s.consentStatus === 'refused' ? 'refused'
          : s.consentStatus === 'withdrawn' ? 'withdrawn'
            : link.purpose === 'reupload' ? (link.usedAt ? 'done' : 'upload')
              : s.consentStatus === 'pending' ? 'consent'
                : !c?.documents.length ? 'upload' : 'done';
      const text = CONSENT_TEXT[CURRENT_CONSENT_VERSION];
      return {
        step, purpose: link.purpose, organization: s.organization.name, firstName: s.fullName.split(' ')[0],
        consentVersion: CURRENT_CONSENT_VERSION,
        text: { en: { ...text.en, who: text.en.who(s.organization.name) }, bn: { ...text.bn, who: text.bn.who(s.organization.name) } },
        certificate: c ? { id: c.id, level: c.level, issuer: c.issuer?.nameEn ?? c.issuerRaw, issuerBn: c.issuer?.nameBn ?? null, rollNo: c.rollNo, registrationNo: c.registrationNo, passingYear: c.passingYear, result: c.result, documents: c.documents.length } : null,
        result: outcome ? { outcome, label: OUTCOME_LABELS[outcome] } : null,
        canWithdraw: !!c?.case && !['FINAL', 'CONSENT_REFUSED', 'WITHDRAWN'].includes(c.case.state) && s.consentStatus === 'given',
        expiresAt: link.expiresAt,
      };
    });
  }

  /** Give or refuse consent. Stores the exact text version, time, hashed IP and user agent. */
  async decide(token: string, decision: 'give' | 'refuse', version: string, language: 'bn' | 'en') {
    if (version !== CURRENT_CONSENT_VERSION) throw new BadRequestException('Consent text has changed; reload the page');
    const link = await this.resolve(token);
    const ctx = requestContext.getStore();
    const res = await this.prisma.tenant(link.orgId, async (tx) => {
      const s = await this.loadSubject(tx, link.subjectId);
      if (s.consentStatus !== 'pending' || link.purpose !== 'consent') throw new BadRequestException('Already answered');
      const settings = await getSettings(tx);
      await tx.subject.update({
        where: { id: s.id },
        data: { consentStatus: decision === 'give' ? 'given' : 'refused', consentAt: new Date(), consentVersion: settings.consentTextVersion === version ? version : version, consentIpHash: hashIp(ctx?.ip, this.salt), consentUserAgent: ctx?.userAgent },
      });
      await this.audit.record(tx, { orgId: s.orgId, actorType: 'employee', actorId: s.id, action: decision === 'give' ? 'consent.given' : 'consent.refused', entityType: 'subject', entityId: s.id, after: { consentStatus: decision === 'give' ? 'given' : 'refused', consentVersion: version, language } });
      if (decision === 'refuse') await tx.consentLink.update({ where: { id: link.id }, data: { usedAt: new Date() } });
      const out: Array<{ caseId: string; hasCleanDoc: boolean }> = [];
      for (const c of s.certificates) {
        if (!c.case || c.case.state !== 'AWAITING_CONSENT') continue;
        await this.workflow.transition(tx, { caseId: c.case.id, to: decision === 'give' ? 'AI_CHECK' : 'CONSENT_REFUSED', actor: employee(s.id) });
        out.push({ caseId: c.case.id, hasCleanDoc: c.documents.some((d) => d.scanStatus === 'clean') });
      }
      return { orgId: s.orgId, cases: out };
    });
    for (const c of res.cases) {
      if (decision === 'refuse') await this.jobs.add(QUEUES.NOTIFICATION, { orgId: res.orgId, caseId: c.caseId, kind: 'hr_consent_refused', idempotencyKey: `notify:refused:${c.caseId}` });
      else if (c.hasCleanDoc) await this.jobs.add(QUEUES.AI_CHECK, { orgId: res.orgId, caseId: c.caseId, idempotencyKey: `ai:${c.caseId}:consent` });
      await this.jobs.add(QUEUES.NOTIFICATION, { orgId: res.orgId, caseId: c.caseId, kind: 'batch_progress', idempotencyKey: `batch:${c.caseId}:${decision}` });
    }
    return this.view(token);
  }

  /** Employee confirms (or corrects) the certificate details HR entered. */
  async confirm(token: string, corrections: { rollNo?: string; registrationNo?: string; passingYear?: number; result?: string }) {
    const link = await this.resolve(token);
    await this.prisma.tenant(link.orgId, async (tx) => {
      const s = await this.loadSubject(tx, link.subjectId);
      if (s.consentStatus !== 'given') throw new BadRequestException('Consent is required first');
      const c = s.certificates[0];
      if (!c) throw new NotFoundException();
      const data = Object.fromEntries(Object.entries(corrections).filter(([, v]) => v !== undefined && v !== ''));
      if (Object.keys(data).length) await tx.certificate.update({ where: { id: c.id }, data });
      await this.audit.record(tx, { orgId: s.orgId, actorType: 'employee', actorId: s.id, action: Object.keys(data).length ? 'certificate.corrected_by_employee' : 'certificate.confirmed_by_employee', entityType: 'certificate', entityId: c.id, before: { rollNo: c.rollNo, registrationNo: c.registrationNo, passingYear: c.passingYear, result: c.result }, after: { ...c, ...data } as Record<string, unknown> });
    });
    return this.view(token);
  }

  async upload(token: string, body: Buffer) {
    const link = await this.resolve(token);
    const res = await this.prisma.tenant(link.orgId, async (tx) => {
      const s = await this.loadSubject(tx, link.subjectId);
      if (s.consentStatus !== 'given') throw new BadRequestException('Consent is required first');
      if (link.usedAt) throw new BadRequestException('This link has already been used');
      const c = s.certificates[0];
      if (!c?.case || ['FINAL', 'CONSENT_REFUSED', 'WITHDRAWN', 'OUTCOME_PROPOSED'].includes(c.case.state)) throw new BadRequestException('No upload is needed now');
      const d = await storeDocument(this.storage, s.orgId, body);
      await tx.document.create({ data: { id: d.id, orgId: s.orgId, certificateId: c.id, storageKey: d.storageKey, sha256: d.sha256, mime: d.mime, pages: d.pages, sizeBytes: d.sizeBytes, uploadedByType: 'employee', uploadedById: s.id } });
      await tx.consentLink.update({ where: { id: link.id }, data: { usedAt: new Date() } }); // link works once
      await this.audit.record(tx, { orgId: s.orgId, actorType: 'employee', actorId: s.id, action: 'document.uploaded', entityType: 'document', entityId: d.id, after: { certificateId: c.id, mime: d.mime, sizeBytes: d.sizeBytes, sha256: d.sha256 } });
      return { orgId: s.orgId, documentId: d.id };
    });
    await this.jobs.add(QUEUES.MALWARE_SCAN, { orgId: res.orgId, documentId: res.documentId, idempotencyKey: `scan:${res.documentId}` });
    return this.view(token);
  }

  /** Withdrawal stops all processing and is logged (privacy section). */
  async withdraw(token: string) {
    const link = await this.resolve(token);
    await this.prisma.tenant(link.orgId, async (tx) => {
      const s = await this.loadSubject(tx, link.subjectId);
      if (s.consentStatus !== 'given') throw new BadRequestException('Nothing to withdraw');
      await tx.subject.update({ where: { id: s.id }, data: { consentStatus: 'withdrawn' } });
      await this.audit.record(tx, { orgId: s.orgId, actorType: 'employee', actorId: s.id, action: 'consent.withdrawn', entityType: 'subject', entityId: s.id, before: { consentStatus: 'given' }, after: { consentStatus: 'withdrawn' } });
      for (const c of s.certificates) {
        if (c.case && !['FINAL', 'CONSENT_REFUSED', 'WITHDRAWN', 'CREATED'].includes(c.case.state)) {
          await this.workflow.transition(tx, { caseId: c.case.id, to: 'WITHDRAWN', actor: employee(s.id) });
        }
      }
    });
    return this.view(token);
  }
}
