import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@validate/database';
import { DEFAULT_SETTINGS, getSettings, JobProducer, renderInvoice, SETTING_KEYS, type Settings } from '@validate/core';
import type { ObjectStorage } from '@validate/adapters';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { UsersService } from '../users/users.service';
import { STORAGE } from '../infra/infra.module';
import type { Principal } from '../auth/principal';
import { actorOf } from '../common/actor';

/** Relyn admin (M10) + billing (M9). Every change writes an audit event with before and after values. */
@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly users: UsersService,
    private readonly jobs: JobProducer,
    @Inject(STORAGE) private readonly storage: ObjectStorage,
  ) {}

  organizations() {
    return this.prisma.relyn(async (tx) => {
      const orgs = await tx.organization.findMany({ orderBy: { createdAt: 'asc' }, include: { _count: { select: { users: true, batches: true, subjects: true } } } });
      const done = await tx.verificationCase.groupBy({ by: ['orgId'], _count: true, where: { state: 'FINAL' } });
      return orgs.map((o) => ({ ...o, completedCases: done.find((d) => d.orgId === o.id)?._count ?? 0 }));
    });
  }

  async createOrganization(u: Principal, b: { name: string; type: 'bank' | 'nbfi' | 'corporate'; pricePerCheckBdt: number; plan?: string; adminEmail: string; adminName: string }) {
    const org = await this.prisma.relyn(async (tx) => {
      const o = await tx.organization.create({ data: { name: b.name, type: b.type, pricePerCheckBdt: b.pricePerCheckBdt, plan: b.plan ?? 'standard' } });
      await this.audit.record(tx, { orgId: o.id, ...actorOf(u), action: 'organization.created', entityType: 'organization', entityId: o.id, after: { name: o.name, type: o.type, pricePerCheckBdt: o.pricePerCheckBdt, status: o.status } });
      return o;
    });
    const admin = await this.users.invite(u, { email: b.adminEmail, name: b.adminName, role: 'ORG_ADMIN', orgId: org.id });
    return { organization: org, firstAdmin: admin };
  }

  updateOrganization(u: Principal, id: string, b: Partial<{ name: string; pricePerCheckBdt: number; plan: string; status: 'active' | 'suspended' | 'closed' }>) {
    return this.prisma.relyn(async (tx) => {
      const before = await tx.organization.findUnique({ where: { id } });
      if (!before) throw new NotFoundException();
      const after = await tx.organization.update({ where: { id }, data: b });
      await this.audit.record(tx, { orgId: id, ...actorOf(u), action: 'organization.updated', entityType: 'organization', entityId: id, before: { name: before.name, pricePerCheckBdt: before.pricePerCheckBdt, plan: before.plan, status: before.status }, after: { name: after.name, pricePerCheckBdt: after.pricePerCheckBdt, plan: after.plan, status: after.status } });
      return after;
    });
  }

  orgUsers(orgId: string) { return this.users.list(orgId); }
  staff() { return this.prisma.relyn((tx) => tx.user.findMany({ where: { orgId: null }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true, email: true, role: true, status: true, createdAt: true } })); }

  issuers() { return this.prisma.relyn((tx) => tx.issuer.findMany({ orderBy: [{ type: 'asc' }, { nameEn: 'asc' }] })); }

  createIssuer(u: Principal, b: Prisma.IssuerCreateInput) {
    return this.prisma.relyn(async (tx) => {
      const i = await tx.issuer.create({ data: b }).catch(() => { throw new ConflictException('An issuer with this name exists'); });
      await this.audit.record(tx, { orgId: null, ...actorOf(u), action: 'issuer.created', entityType: 'issuer', entityId: i.id, after: { ...b } as Record<string, unknown> });
      return i;
    });
  }

  updateIssuer(u: Principal, id: string, b: Prisma.IssuerUpdateInput) {
    return this.prisma.relyn(async (tx) => {
      const before = await tx.issuer.findUnique({ where: { id } });
      if (!before) throw new NotFoundException();
      const after = await tx.issuer.update({ where: { id }, data: b });
      await this.audit.record(tx, { orgId: null, ...actorOf(u), action: 'issuer.updated', entityType: 'issuer', entityId: id, before: before as unknown as Record<string, unknown>, after: after as unknown as Record<string, unknown> });
      return after;
    });
  }

  settings() { return this.prisma.relyn((tx) => getSettings(tx)); }

  updateSettings(u: Principal, b: Partial<Settings>) {
    return this.prisma.relyn(async (tx) => {
      const before = await getSettings(tx);
      for (const k of SETTING_KEYS) {
        if (b[k] === undefined) continue;
        await tx.setting.upsert({ where: { key: k }, update: { value: b[k] as Prisma.InputJsonValue, updatedBy: u.userId }, create: { key: k, value: b[k] as Prisma.InputJsonValue, updatedBy: u.userId } });
      }
      const after = await getSettings(tx);
      await this.audit.record(tx, { orgId: null, ...actorOf(u), action: 'settings.updated', entityType: 'settings', entityId: 'global', before: before as unknown as Record<string, unknown>, after: after as unknown as Record<string, unknown> });
      return after;
    });
  }

  /** Queue health: cases by state, oldest open case, issuer backlog, job queues (M10). */
  health() {
    return this.prisma.relyn(async (tx) => {
      const byState = await tx.verificationCase.groupBy({ by: ['state'], _count: true });
      const oldest = await tx.verificationCase.findFirst({ where: { state: { notIn: ['FINAL', 'CONSENT_REFUSED', 'WITHDRAWN'] } }, orderBy: { createdAt: 'asc' }, select: { id: true, state: true, createdAt: true } });
      const backlog = await tx.issuerRequest.groupBy({ by: ['issuerId', 'status'], _count: true, where: { status: { in: ['draft', 'sent', 'overdue'] } } });
      const issuers = await tx.issuer.findMany({ where: { id: { in: [...new Set(backlog.map((b) => b.issuerId))] } }, select: { id: true, nameEn: true } });
      const overdueCases = await tx.verificationCase.count({ where: { state: { notIn: ['FINAL', 'CONSENT_REFUSED', 'WITHDRAWN'] }, slaDueAt: { lte: new Date() } } });
      const queues = await this.jobs.counts().catch(() => null);
      return {
        byState: Object.fromEntries(byState.map((s) => [s.state, s._count])), oldestOpenCase: oldest, overdueCases,
        issuerBacklog: backlog.map((b) => ({ issuer: issuers.find((i) => i.id === b.issuerId)?.nameEn ?? b.issuerId, status: b.status, count: b._count })),
        queues,
      };
    });
  }

  fraudPatterns() { return this.prisma.relyn((tx) => tx.fraudPattern.findMany({ orderBy: { createdAt: 'desc' } })); }

  createFraudPattern(u: Principal, b: { type: string; data: Record<string, unknown>; sourceCaseId?: string }) {
    return this.prisma.relyn(async (tx) => {
      const p = await tx.fraudPattern.create({ data: { type: b.type, data: b.data as Prisma.InputJsonValue, sourceCaseId: b.sourceCaseId } });
      await this.audit.record(tx, { orgId: null, ...actorOf(u), action: 'fraud_pattern.created', entityType: 'fraud_pattern', entityId: p.id, after: { type: p.type } });
      return p;
    });
  }

  // ------------------------------ Billing (M9) ------------------------------

  invoices() {
    return this.prisma.relyn((tx) => tx.invoice.findMany({ orderBy: [{ period: 'desc' }], include: { organization: { select: { name: true } } } }));
  }

  /** Monthly invoice per organisation: service fees + VAT + pass-through issuer fees. Totals equal the usage records to the taka. */
  async generateInvoices(u: Principal, period: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new BadRequestException('Period must be YYYY-MM');
    const [y, m] = period.split('-').map(Number) as [number, number];
    const from = new Date(Date.UTC(y, m - 1, 1)), to = new Date(Date.UTC(y, m, 1));
    return this.prisma.relyn(async (tx) => {
      const settings = await getSettings(tx);
      const orgs = await tx.organization.findMany();
      const out = [];
      for (const org of orgs) {
        const existing = await tx.invoice.findUnique({ where: { orgId_period: { orgId: org.id, period } } });
        if (existing) { out.push({ ...existing, skipped: true }); continue; }
        const usage = await tx.usageRecord.findMany({ where: { orgId: org.id, invoiceId: null, createdAt: { gte: from, lt: to } }, orderBy: { createdAt: 'asc' } });
        if (!usage.length) continue;
        const subtotal = usage.reduce((s, r) => s + r.unitPriceBdt, 0);
        const passThrough = usage.reduce((s, r) => s + r.passThroughBdt, 0);
        const vat = Math.round((subtotal * settings.vatPercent) / 100);
        const total = subtotal + vat + passThrough;
        const inv = await tx.invoice.create({ data: { orgId: org.id, period, subtotalBdt: subtotal, passThroughBdt: passThrough, vatBdt: vat, totalBdt: total, status: 'issued' } });
        await tx.usageRecord.updateMany({ where: { id: { in: usage.map((r) => r.id) } }, data: { invoiceId: inv.id } });
        const number = `VAL-${period.replace('-', '')}-${inv.id.slice(0, 6).toUpperCase()}`;
        const pdf = await renderInvoice({ invoiceNumber: number, organization: org.name, period, issuedAt: new Date(), vatPercent: settings.vatPercent,
          lines: usage.map((r) => ({ caseRef: r.caseId.slice(0, 8).toUpperCase(), date: r.createdAt, unitPriceBdt: r.unitPriceBdt, passThroughBdt: r.passThroughBdt })),
          subtotalBdt: subtotal, passThroughBdt: passThrough, vatBdt: vat, totalBdt: total });
        const pdfKey = `orgs/${org.id}/invoices/${inv.id}.pdf`;
        await this.storage.put(pdfKey, pdf, 'application/pdf');
        const saved = await tx.invoice.update({ where: { id: inv.id }, data: { pdfKey } });
        await this.audit.record(tx, { orgId: org.id, ...actorOf(u), action: 'invoice.issued', entityType: 'invoice', entityId: inv.id, after: { period, subtotalBdt: subtotal, vatBdt: vat, passThroughBdt: passThrough, totalBdt: total, lines: usage.length } });
        out.push(saved);
      }
      await this.audit.record(tx, { orgId: null, ...actorOf(u), action: 'invoice.generation_run', entityType: 'invoices', entityId: period, after: { period, issued: out.filter((o) => !('skipped' in o)).length } });
      return out;
    });
  }

  markPaid(u: Principal, id: string, reference: string) {
    return this.prisma.relyn(async (tx) => {
      const inv = await tx.invoice.findUnique({ where: { id } });
      if (!inv) throw new NotFoundException();
      if (inv.status === 'paid') throw new ConflictException('Already paid');
      const after = await tx.invoice.update({ where: { id }, data: { status: 'paid', paidAt: new Date() } });
      await this.audit.record(tx, { orgId: inv.orgId, ...actorOf(u), action: 'invoice.paid', entityType: 'invoice', entityId: id, before: { status: inv.status }, after: { status: 'paid', paymentReference: reference } });
      return after;
    });
  }
}
export { DEFAULT_SETTINGS };
