import { Controller, Get, Header, NotFoundException, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { Prisma } from '@validate/database';
import { customerVisibleOutcome, cursorQuerySchema, type CaseState, type Outcome } from '@validate/shared';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FilesService } from '../infra/files.service';
import { ZodPipe } from '../common/zod.pipe';
import { actorOf, page, toCsv } from '../common/actor';

const auditQuery = cursorQuerySchema.extend({
  batchId: z.string().uuid().optional(), subjectId: z.string().uuid().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  cursor: z.string().regex(/^\d+$/).optional(),
});
const searchOr = (q: string): Prisma.SubjectWhereInput[] => [
  { fullName: { contains: q, mode: 'insensitive' } }, { employeeRef: { contains: q, mode: 'insensitive' } }, ...(/^\d{4}$/.test(q) ? [{ nidLast4: q }] : []),
];
const subjectsQuery = cursorQuerySchema.extend({ search: z.string().trim().max(80).optional() });
const reportsQuery = cursorQuerySchema.extend({ outcome: z.enum(['verified', 'not_genuine', 'unable_to_verify', 'consent_refused', 'withdrawn']).optional() });

/** Customer read endpoints: subjects, reports, audit log, invoices. All scoped to the token's org. */
@ApiTags('customer')
@ApiBearerAuth()
@Controller()
export class CustomerController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly files: FilesService) {}

  private hrFilter(u: Principal) { return u.role === 'HR_OPERATOR' ? { batch: { createdBy: u.userId! } } : {}; }

  @Get('subjects')
  @RequirePermissions('batch:read')
  async subjects(@CurrentUser() u: Principal, @Query(new ZodPipe(subjectsQuery)) q: z.infer<typeof subjectsQuery>) {
    if (!u.orgId) throw new NotFoundException();
    return this.prisma.tenant(u.orgId, async (tx) => {
      const rows = await tx.subject.findMany({
        where: { orgId: u.orgId!, ...this.hrFilter(u), ...(q.search ? { OR: searchOr(q.search) } : {}) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: q.limit + 1, ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
        select: { id: true, employeeRef: true, fullName: true, department: true, nidLast4: true, consentStatus: true, batch: { select: { id: true, name: true } },
          certificates: { select: { level: true, issuerRaw: true, case: { select: { id: true, state: true, outcome: true } } } } },
      });
      return page(rows.map((s) => {
        const c = s.certificates[0];
        const outcome = c?.case ? customerVisibleOutcome(c.case.state as CaseState, c.case.outcome as Outcome | null) : null;
        return { id: s.id, employeeRef: s.employeeRef, fullName: s.fullName, department: s.department, nidLast4: s.nidLast4, consentStatus: s.consentStatus, batch: s.batch,
          level: c?.level, issuer: c?.issuerRaw, status: outcome ? 'completed' : c?.case ? (c.case.state === 'AWAITING_CONSENT' ? 'awaiting_consent' : c.case.state === 'CREATED' ? 'draft' : 'in_progress') : 'draft', outcome };
      }), q.limit);
    });
  }

  @Get('subjects/:id')
  @RequirePermissions('subject:read')
  async subject(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string) {
    if (!u.orgId) throw new NotFoundException(); // Relyn staff use /ops
    const s = await this.prisma.tenant(u.orgId, (tx) => tx.subject.findFirst({
      where: { id, orgId: u.orgId!, ...this.hrFilter(u) },
      select: {
        id: true, employeeRef: true, fullName: true, nameBn: true, department: true, nidLast4: true, consentStatus: true, consentAt: true, batchId: true,
        batch: { select: { name: true } },
        certificates: { select: { id: true, level: true, issuerRaw: true, rollNo: true, registrationNo: true, passingYear: true, result: true,
          issuer: { select: { nameEn: true } },
          checks: { select: { type: true, status: true, isMock: true, completedAt: true }, orderBy: { createdAt: 'asc' } },
          documents: { select: { id: true, uploadedByType: true, uploadedAt: true, scanStatus: true } },
          case: { select: { id: true, state: true, outcome: true, outcomeReason: true, decidedAt: true, reports: { where: { supersededAt: null }, select: { id: true, version: true, generatedAt: true } } } } } },
      },
    }));
    if (!s) throw new NotFoundException();
    return {
      ...s,
      certificates: s.certificates.map((c) => {
        const outcome = c.case ? customerVisibleOutcome(c.case.state as CaseState, c.case.outcome as Outcome | null) : null;
        // Customers see check types and pass/fail only; AI scores and flags stay with analysts until a decision
        return { ...c, checks: c.checks.map((k) => ({ type: k.type, status: outcome ? k.status : k.status === 'pending' ? 'pending' : 'done', isMock: k.isMock, completedAt: k.completedAt })),
          case: c.case ? { id: c.case.id, status: outcome ? 'completed' : c.case.state === 'AWAITING_CONSENT' ? 'awaiting_consent' : 'in_progress', outcome, outcomeReason: outcome ? c.case.outcomeReason : null, decidedAt: outcome ? c.case.decidedAt : null, report: outcome ? c.case.reports[0] ?? null : null } : null };
      }),
    };
  }

  /** Signed 5-minute URL to the latest report PDF. Every issuance is audited. */
  @Get('cases/:id/report.pdf')
  @RequirePermissions('report:read')
  async report(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string) {
    if (!u.orgId) throw new NotFoundException();
    return this.prisma.tenant(u.orgId, async (tx) => {
      const r = await tx.report.findFirst({ where: { caseId: id, orgId: u.orgId!, supersededAt: null, case: { state: 'FINAL', certificate: { subject: this.hrFilter(u) } } }, orderBy: { version: 'desc' } });
      if (!r) throw new NotFoundException();
      await this.audit.record(tx, { orgId: u.orgId, ...actorOf(u), action: 'report.downloaded', entityType: 'report', entityId: r.id });
      return { url: this.files.signedUrl(r.pdfKey), version: r.version, expiresInSeconds: 300 };
    });
  }

  @Get('reports')
  @RequirePermissions('report:read')
  reports(@CurrentUser() u: Principal, @Query(new ZodPipe(reportsQuery)) q: z.infer<typeof reportsQuery>) {
    if (!u.orgId) throw new NotFoundException();
    return this.prisma.tenant(u.orgId, async (tx) => {
      const rows = await tx.verificationCase.findMany({
        where: { orgId: u.orgId!, state: { in: ['FINAL', 'CONSENT_REFUSED', 'WITHDRAWN'] }, outcome: q.outcome, certificate: { subject: this.hrFilter(u) } },
        orderBy: [{ decidedAt: 'desc' }, { id: 'desc' }], take: q.limit + 1, ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
        select: { id: true, outcome: true, outcomeReason: true, decidedAt: true, state: true,
          certificate: { select: { level: true, issuerRaw: true, subject: { select: { id: true, employeeRef: true, fullName: true, batch: { select: { name: true } } } } } },
          reports: { where: { supersededAt: null }, select: { id: true, version: true } } },
      });
      return page(rows, q.limit);
    });
  }

  @Get('audit-events')
  @RequirePermissions('audit:read')
  async auditEvents(@CurrentUser() u: Principal, @Query(new ZodPipe(auditQuery)) q: z.infer<typeof auditQuery>) {
    const rows = await this.queryAudit(u, q, q.limit + 1);
    const hasMore = rows.length > q.limit;
    const items = (hasMore ? rows.slice(0, q.limit) : rows).map((r) => ({ ...r, id: r.id.toString() }));
    return { items, nextCursor: hasMore ? items[items.length - 1]!.id : null };
  }

  /** Audit export for Bangladesh Bank inspections. The export itself is audited. */
  @Get('audit-events/export.csv')
  @RequirePermissions('audit:export')
  @Header('content-type', 'text/csv; charset=utf-8')
  @Header('content-disposition', 'attachment; filename="audit-events.csv"')
  async auditExport(@CurrentUser() u: Principal, @Query(new ZodPipe(auditQuery)) q: z.infer<typeof auditQuery>) {
    const rows = await this.queryAudit(u, { ...q, cursor: undefined }, 100_000);
    await this.prisma.scoped(u.orgId ? { kind: 'tenant', orgId: u.orgId } : { kind: 'relyn' }, (tx) =>
      this.audit.record(tx, { orgId: u.orgId, ...actorOf(u), action: 'audit.exported', entityType: 'audit_events', entityId: q.batchId ?? 'all', after: { rows: rows.length } }));
    return '﻿' + toCsv(['id', 'time', 'actor_type', 'actor_id', 'action', 'entity_type', 'entity_id', 'before', 'after', 'reason', 'hash'],
      rows.map((r) => [r.id.toString(), r.createdAt, r.actorType, r.actorId, r.action, r.entityType, r.entityId, JSON.stringify(r.before ?? null), JSON.stringify(r.after ?? null), r.reason, r.hash]));
  }

  private async queryAudit(u: Principal, q: z.infer<typeof auditQuery>, take: number) {
    const scope = u.orgId ? { kind: 'tenant' as const, orgId: u.orgId } : { kind: 'relyn' as const };
    return this.prisma.scoped(scope, async (tx) => {
      let entityIds: string[] | undefined;
      if (q.batchId || q.subjectId) {
        const subjects = await tx.subject.findMany({ where: { ...(q.batchId ? { batchId: q.batchId } : {}), ...(q.subjectId ? { id: q.subjectId } : {}), ...(u.orgId ? { orgId: u.orgId } : {}) },
          select: { id: true, certificates: { select: { id: true, documents: { select: { id: true } }, case: { select: { id: true, reports: { select: { id: true } } } } } } } });
        entityIds = [q.batchId, q.subjectId].filter(Boolean) as string[];
        for (const s of subjects) {
          entityIds.push(s.id);
          for (const c of s.certificates) { entityIds.push(c.id, ...c.documents.map((d) => d.id)); if (c.case) entityIds.push(c.case.id, ...c.case.reports.map((r) => r.id)); }
        }
      }
      return tx.auditEvent.findMany({
        where: {
          ...(u.orgId ? { orgId: u.orgId } : {}),
          ...(entityIds ? { entityId: { in: entityIds } } : {}),
          createdAt: { gte: q.from ? new Date(q.from) : undefined, lt: q.to ? new Date(new Date(q.to).getTime() + 86_400_000) : undefined },
          ...(q.cursor ? { id: { lt: BigInt(q.cursor) } } : {}),
        },
        orderBy: { id: 'desc' }, take,
      });
    });
  }

  @Get('invoices')
  @RequirePermissions('invoice:read')
  invoices(@CurrentUser() u: Principal) {
    return this.prisma.tenant(u.orgId!, (tx) => tx.invoice.findMany({ where: { orgId: u.orgId! }, orderBy: { period: 'desc' } }));
  }

  @Get('invoices/:id/pdf')
  @RequirePermissions('invoice:read')
  async invoicePdf(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string) {
    const inv = await this.prisma.tenant(u.orgId!, (tx) => tx.invoice.findFirst({ where: { id, orgId: u.orgId! } }));
    if (!inv?.pdfKey) throw new NotFoundException();
    return { url: this.files.signedUrl(inv.pdfKey), expiresInSeconds: 300 };
  }
}
