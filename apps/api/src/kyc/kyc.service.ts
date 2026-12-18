import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import sharp from 'sharp';
import type { Prisma } from '@validate/database';
import { aad, FieldCrypto, JobProducer, QUEUES } from '@validate/core';
import type { ObjectStorage } from '@validate/adapters';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { STORAGE } from '../infra/infra.module';
import { FilesService } from '../infra/files.service';
import type { Principal } from '../auth/principal';
import { actorOf } from '../common/actor';
import { storeDocument, viewKey } from '../documents/intake';

/** Same limit as the worker's NID check. */
const MIN_NID_PX = 800;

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
        where: { orgId: u.orgId!, ...(status ? { status: status as App['status'] } : {}) }, orderBy: { createdAt: 'desc' }, take: 200,
      });
      const counts = await tx.kycApplication.groupBy({ by: ['status'], where: { orgId: u.orgId! }, _count: true });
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
      // Check the size before storing: on a small photo the Bangla address is a few pixels tall and cannot be read safely
      const meta = await sharp(f.buffer).metadata().catch(() => null);
      if (!meta?.width || !meta.height) throw new BadRequestException('Upload a photo (JPG or PNG) of the NID card');
      if (Math.max(meta.width, meta.height) < MIN_NID_PX) throw new BadRequestException(`This photo is too small (${meta.width}×${meta.height} px). Upload a clear photo of the ${side} of the card, at least ${MIN_NID_PX} px wide — a phone camera photo or a scan, not a screenshot thumbnail.`);
      const doc = await storeDocument(this.storage, orgId, f.buffer);
      if (!doc.mime.startsWith('image/')) throw new BadRequestException('Upload a photo (JPG or PNG) of the NID card');
      await tx.kycApplication.update({ where: { id }, data: side === 'front' ? { nidFrontKey: doc.storageKey } : { nidBackKey: doc.storageKey } });
      await this.audit.record(tx, { orgId, ...actorOf(u), action: 'kyc.nid_uploaded', entityType: 'kyc_application', entityId: id, after: { side } });
      return { ok: true };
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
      const where = { status: { in: status && (POLICE_STATUSES as readonly string[]).includes(status) ? [status as App['status']] : [...POLICE_STATUSES] } };
      const rows = await tx.kycApplication.findMany({ where, orderBy: { sentToPoliceAt: 'desc' }, take: 200 });
      const orgs = await tx.organization.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.orgId))] } }, select: { id: true, name: true } });
      const counts = await tx.kycApplication.groupBy({ by: ['status'], where: { status: { in: [...POLICE_STATUSES] } }, _count: true });
      return {
        items: rows.map((a) => ({ ...this.summary(a), bank: orgs.find((o) => o.id === a.orgId)?.name ?? null })),
        counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
      };
    });
  }

  async policeGet(u: Principal, id: string) {
    return this.prisma.relyn(async (tx) => {
      const a = await tx.kycApplication.findFirst({ where: { id, status: { in: [...POLICE_STATUSES] } } });
      if (!a) throw new NotFoundException();
      const bank = await tx.organization.findUnique({ where: { id: a.orgId }, select: { name: true } });
      // the police see personal data: record every view
      await this.audit.record(tx, { orgId: a.orgId, ...actorOf(u), action: 'kyc.police_viewed', entityType: 'kyc_application', entityId: id });
      return { ...this.detail(a), bank: bank?.name ?? null };
    });
  }

  async policeDecide(u: Principal, id: string, decision: 'verified' | 'rejected', note: string) {
    return this.prisma.relyn(async (tx) => {
      const a = await tx.kycApplication.findFirst({ where: { id, status: 'sent_to_police' } });
      if (!a) throw new NotFoundException();
      const status = decision === 'verified' ? 'police_verified' : 'police_rejected';
      await tx.kycApplication.update({ where: { id }, data: { status, policeBy: u.userId!, policeNote: note, policeAt: new Date() } });
      await this.audit.record(tx, { orgId: a.orgId, ...actorOf(u), action: `kyc.${status}`, entityType: 'kyc_application', entityId: id, before: { status: a.status }, after: { status }, reason: note.slice(0, 300) });
      return { ok: true };
    });
  }

  // ------------------------------------------------------------- helpers

  private async load(tx: Prisma.TransactionClient, orgId: string, id: string) {
    const a = await tx.kycApplication.findFirst({ where: { id, orgId } });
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
      nidFrontUrl: img(a.nidFrontKey), nidBackUrl: img(a.nidBackKey),
      policeNote: a.policeNote,
    };
  }
}
