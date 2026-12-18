import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@validate/database';
import { aad, FieldCrypto, JobProducer, QUEUES } from '@validate/core';
import type { ObjectStorage } from '@validate/adapters';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { STORAGE } from '../infra/infra.module';
import { FilesService } from '../infra/files.service';
import type { Principal } from '../auth/principal';
import { actorOf } from '../common/actor';
import { sniff, storeDocument, viewKey } from '../documents/intake';
import { pdfImages } from './pdf-images';

export interface KycInput { fullName: string; nid: string; phone: string; address: string }
type App = Prisma.KycApplicationGetPayload<object>;

const POLICE_STATUSES = ['sent_to_police', 'police_verified', 'police_rejected'] as const;

/**
 * New-customer KYC for a bank: an accountant types the customer's details, uploads the NID card,
 * the worker reads the card with the AI model and compares name, NID number and address.
 * A full match passes; any difference is reported as fraud. Passed applications can be sent
 * to the police, who see the details and the card images and record their decision.
 */
@Injectable()
export class KycService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly crypto: FieldCrypto,
    private readonly jobs: JobProducer,
    private readonly files: FilesService,
    @Inject(STORAGE) private readonly storage: ObjectStorage,
  ) {}

  // ------------------------------------------------------------- accountant

  async create(u: Principal, b: KycInput) {
    const orgId = u.orgId!;
    return this.prisma.tenant(orgId, async (tx) => {
      const a = await tx.kycApplication.create({ data: {
        orgId, createdBy: u.userId!, fullName: b.fullName, address: b.address,
        nidEnc: this.crypto.encrypt(b.nid, aad.kycNid(orgId)), nidLast4: b.nid.slice(-4),
        phoneEnc: this.crypto.encrypt(b.phone, aad.kycPhone(orgId)),
      } });
      await this.audit.record(tx, { orgId, ...actorOf(u), action: 'kyc.created', entityType: 'kyc_application', entityId: a.id, after: { nidLast4: a.nidLast4 } });
      return { id: a.id };
    });
  }

  async list(u: Principal, status?: string) {
    return this.prisma.tenant(u.orgId!, async (tx) => {
      const rows = await tx.kycApplication.findMany({
        where: { orgId: u.orgId!, deletedAt: null, ...(status ? { status: status as App['status'] } : {}) }, orderBy: { createdAt: 'desc' }, take: 200,
      });
      const counts = await tx.kycApplication.groupBy({ by: ['status'], where: { orgId: u.orgId!, deletedAt: null }, _count: true });
      return { items: rows.map((a) => this.summary(a)), counts: Object.fromEntries(counts.map((c) => [c.status, c._count])) };
    });
  }

  async get(u: Principal, id: string) {
    return this.prisma.tenant(u.orgId!, async (tx) => this.detail(await this.load(tx, u.orgId!, id)));
  }

  async uploadNid(u: Principal, id: string, side: 'front' | 'back', f: Express.Multer.File) {
    const orgId = u.orgId!;
    return this.prisma.tenant(orgId, async (tx) => {
      const a = await this.load(tx, orgId, id);
      if (!['draft', 'unreadable', 'fraud', 'passed'].includes(a.status)) throw new ConflictException('This application can no longer be changed');
      const doc = await storeDocument(this.storage, orgId, f.buffer);
      if (!doc.mime.startsWith('image/')) throw new BadRequestException('Upload a photo (JPG or PNG) of the NID card');
      await tx.kycApplication.update({ where: { id }, data: side === 'front' ? { nidFrontKey: doc.storageKey } : { nidBackKey: doc.storageKey } });
      await this.audit.record(tx, { orgId, ...actorOf(u), action: 'kyc.nid_uploaded', entityType: 'kyc_application', entityId: id, after: { side } });
      return { ok: true };
    });
  }

  /**
   * One upload box: two pictures (front and back, any order), one picture with both sides, or a PDF
   * (scan with one or two pictures inside). The worker works out which side is which.
   */
  async uploadNidFiles(u: Principal, id: string, files: Express.Multer.File[]) {
    const orgId = u.orgId!;
    if (!files.length) throw new BadRequestException('Choose the NID: two pictures (front and back), or one PDF');
    const pictures: Buffer[] = [];
    for (const f of files) {
      const t = sniff(f.buffer);
      if (t.mime === 'application/pdf') {
        const imgs = await pdfImages(f.buffer, 2);
        if (!imgs.length) throw new BadRequestException('This PDF has no scanned picture of the card inside. Upload a scan or photos of the NID instead.');
        pictures.push(...imgs);
      } else pictures.push(f.buffer);
    }
    if (pictures.length > 2) throw new BadRequestException('Upload at most two pictures: the front and the back of the NID');
    return this.prisma.tenant(orgId, async (tx) => {
      const a = await this.load(tx, orgId, id);
      if (!['draft', 'unreadable', 'fraud', 'passed'].includes(a.status)) throw new ConflictException('This application can no longer be changed');
      const keys: string[] = [];
      for (const p of pictures) {
        const doc = await storeDocument(this.storage, orgId, p);
        if (!doc.mime.startsWith('image/')) throw new BadRequestException('Upload pictures (JPG or PNG) or a PDF of the NID card');
        keys.push(doc.storageKey);
      }
      // one picture: it holds both sides (same key twice); two: provisional order, fixed by the check
      await tx.kycApplication.update({ where: { id }, data: { nidFrontKey: keys[0]!, nidBackKey: keys[1] ?? keys[0]! } });
      await this.audit.record(tx, { orgId, ...actorOf(u), action: 'kyc.nid_uploaded', entityType: 'kyc_application', entityId: id, after: { files: files.length, pictures: keys.length, pdf: files.some((f) => f.buffer.subarray(0, 5).toString('latin1') === '%PDF-') } });
      return { ok: true, pictures: keys.length };
    });
  }

  /** Start (or re-run) the NID check. Needs the front and back of the card (the address is on the back). */
  async check(u: Principal, id: string) {
    const orgId = u.orgId!;
    await this.prisma.tenant(orgId, async (tx) => {
      const a = await this.load(tx, orgId, id);
      if (!a.nidFrontKey || !a.nidBackKey) throw new BadRequestException('Upload both sides of the NID card first');
      if (!['draft', 'unreadable', 'fraud', 'passed'].includes(a.status)) throw new ConflictException('This application can no longer be checked');
      await tx.kycApplication.update({ where: { id }, data: { status: 'checking', extracted: undefined, matchResult: undefined, aiReason: null } });
      await this.audit.record(tx, { orgId, ...actorOf(u), action: 'kyc.check_started', entityType: 'kyc_application', entityId: id });
    });
    await this.jobs.add(QUEUES.KYC_CHECK, { orgId, kycId: id, idempotencyKey: `kyc:${id}:${Date.now()}` });
    return { ok: true };
  }

  /**
   * "Needs manual check": the accountant compared the NID image with the typed details and confirms they match.
   * Only when the automatic check found no clear mismatch (a fraud result cannot be overridden), and a note is required.
   */
  async confirmManually(u: Principal, id: string, note: string) {
    const orgId = u.orgId!;
    const text = (note ?? '').trim();
    if (text.length < 5) throw new BadRequestException('Write what you checked on the card (at least a few words)');
    return this.prisma.tenant(orgId, async (tx) => {
      const a = await this.load(tx, orgId, id);
      const m = a.matchResult as Record<string, { state?: string; ok?: boolean }> | null;
      if (a.status !== 'unreadable' || !m) throw new ConflictException('Only applications that need a manual check can be confirmed by hand');
      if (Object.values(m).some((f) => f.state === 'mismatch')) throw new ConflictException('The card clearly does not match — this cannot be confirmed by hand');
      const reason = `Confirmed by hand by the accountant after comparing the NID card: "${text.slice(0, 300)}". (Automatic check: ${a.aiReason ?? ''})`;
      await tx.kycApplication.update({ where: { id }, data: { status: 'passed', aiReason: reason.slice(0, 1000) } });
      await this.audit.record(tx, { orgId, ...actorOf(u), action: 'kyc.manual_confirmed', entityType: 'kyc_application', entityId: id, before: { status: a.status }, after: { status: 'passed', fields: Object.fromEntries(Object.entries(m).map(([k, f]) => [k, f.state ?? (f.ok ? 'match' : 'mismatch')])) } });
      return { ok: true };
    });
  }

  /**
   * Remove an application from the accountant's list. Not once it is with the police (that record belongs to
   * the police check). The row is kept with deleted_at for the audit trail; the audit log records who and when.
   */
  async remove(u: Principal, id: string) {
    const orgId = u.orgId!;
    return this.prisma.tenant(orgId, async (tx) => {
      const a = await this.load(tx, orgId, id);
      if ((POLICE_STATUSES as readonly string[]).includes(a.status)) throw new ConflictException('This application is with the police and cannot be deleted');
      if (a.status === 'checking') throw new ConflictException('Wait until the NID check has finished, then delete');
      await tx.kycApplication.update({ where: { id }, data: { deletedAt: new Date(), deletedBy: u.userId! } });
      await this.audit.record(tx, { orgId, ...actorOf(u), action: 'kyc.deleted', entityType: 'kyc_application', entityId: id, before: { status: a.status, nidLast4: a.nidLast4 } });
      return { ok: true };
    });
  }

  async sendToPolice(u: Principal, id: string) {
    const orgId = u.orgId!;
    return this.prisma.tenant(orgId, async (tx) => {
      const a = await this.load(tx, orgId, id);
      if (a.status !== 'passed') throw new ConflictException('Only applications that passed the NID check can go to police verification');
      await tx.kycApplication.update({ where: { id }, data: { status: 'sent_to_police', sentToPoliceBy: u.userId!, sentToPoliceAt: new Date() } });
      await this.audit.record(tx, { orgId, ...actorOf(u), action: 'kyc.sent_to_police', entityType: 'kyc_application', entityId: id, before: { status: a.status }, after: { status: 'sent_to_police' } });
      return { ok: true };
    });
  }

  // ------------------------------------------------------------- police

  async policeList(status?: string) {
    return this.prisma.relyn(async (tx) => {
      const where = { deletedAt: null, status: { in: status && (POLICE_STATUSES as readonly string[]).includes(status) ? [status as App['status']] : [...POLICE_STATUSES] } };
      const rows = await tx.kycApplication.findMany({ where, orderBy: { sentToPoliceAt: 'desc' }, take: 200 });
      const orgs = await tx.organization.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.orgId))] } }, select: { id: true, name: true } });
      const counts = await tx.kycApplication.groupBy({ by: ['status'], where: { deletedAt: null, status: { in: [...POLICE_STATUSES] } }, _count: true });
      return {
        items: rows.map((a) => ({ ...this.summary(a), bank: orgs.find((o) => o.id === a.orgId)?.name ?? null })),
        counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
      };
    });
  }

  async policeGet(u: Principal, id: string) {
    return this.prisma.relyn(async (tx) => {
      const a = await tx.kycApplication.findFirst({ where: { id, deletedAt: null, status: { in: [...POLICE_STATUSES] } } });
      if (!a) throw new NotFoundException();
      const bank = await tx.organization.findUnique({ where: { id: a.orgId }, select: { name: true } });
      // the police see personal data: record every view
      await this.audit.record(tx, { orgId: a.orgId, ...actorOf(u), action: 'kyc.police_viewed', entityType: 'kyc_application', entityId: id });
      return { ...this.detail(a), bank: bank?.name ?? null };
    });
  }

  async policeDecide(u: Principal, id: string, decision: 'verified' | 'rejected', note: string) {
    return this.prisma.relyn(async (tx) => {
      const a = await tx.kycApplication.findFirst({ where: { id, deletedAt: null, status: 'sent_to_police' } });
      if (!a) throw new NotFoundException();
      const status = decision === 'verified' ? 'police_verified' : 'police_rejected';
      await tx.kycApplication.update({ where: { id }, data: { status, policeBy: u.userId!, policeNote: note, policeAt: new Date() } });
      await this.audit.record(tx, { orgId: a.orgId, ...actorOf(u), action: `kyc.${status}`, entityType: 'kyc_application', entityId: id, before: { status: a.status }, after: { status }, reason: note.slice(0, 300) });
      return { ok: true };
    });
  }

  // ------------------------------------------------------------- helpers

  private async load(tx: Prisma.TransactionClient, orgId: string, id: string) {
    const a = await tx.kycApplication.findFirst({ where: { id, orgId, deletedAt: null } });
    if (!a) throw new NotFoundException();
    return a;
  }

  private summary(a: App) {
    return { id: a.id, fullName: a.fullName, nidLast4: a.nidLast4, status: a.status, createdAt: a.createdAt, checkedAt: a.checkedAt, sentToPoliceAt: a.sentToPoliceAt, policeAt: a.policeAt, aiReason: a.aiReason };
  }

  private detail(a: App) {
    const img = (key: string | null) => (key ? this.files.signedUrl(viewKey(key, 'image/jpeg'), 15 * 60) : null);
    return {
      ...this.summary(a),
      nid: this.crypto.decrypt(a.nidEnc, aad.kycNid(a.orgId)),
      phone: this.crypto.decrypt(a.phoneEnc, aad.kycPhone(a.orgId)),
      address: a.address, extracted: a.extracted, matchResult: a.matchResult, aiModel: a.aiModel,
      nidFrontUrl: img(a.nidFrontKey), nidBackUrl: a.nidBackKey === a.nidFrontKey ? null : img(a.nidBackKey), nidOnePicture: !!a.nidFrontKey && a.nidBackKey === a.nidFrontKey,
      policeNote: a.policeNote,
    };
  }
}
