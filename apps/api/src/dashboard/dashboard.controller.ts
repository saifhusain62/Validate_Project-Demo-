import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Prisma } from '@validate/database';
import { AnySignedIn, CurrentUser } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { scopeOf } from '../auth/tenant';
import { PrismaService } from '../prisma/prisma.service';

const OPEN = ['CREATED', 'AWAITING_CONSENT', 'AI_CHECK', 'IDENTITY_CHECK', 'IN_REVIEW', 'ISSUER_PENDING', 'OUTCOME_PROPOSED'] as const;
const pct = (now: number, prev: number) => (prev === 0 ? (now > 0 ? 100 : 0) : Math.round(((now - prev) / prev) * 1000) / 10);

/** Role-aware home dashboard: customers see their organisation, Relyn staff see the platform. */
@ApiTags('dashboard')
@ApiBearerAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('summary')
  @AnySignedIn()
  summary(@CurrentUser() u: Principal) {
    const scope = scopeOf(u);
    const org: Prisma.VerificationCaseWhereInput = scope.kind === 'tenant' ? { orgId: scope.orgId } : {};
    return this.prisma.scoped(scope, async (tx) => {
      const now = Date.now(), d30 = new Date(now - 30 * 86_400_000), d60 = new Date(now - 60 * 86_400_000);
      const count = (w: Prisma.VerificationCaseWhereInput) => tx.verificationCase.count({ where: { ...org, ...w } });
      const [total, verified, notGenuine, unable, refused, open, review] = await Promise.all([
        count({}), count({ state: 'FINAL', outcome: 'verified' }), count({ state: 'FINAL', outcome: 'not_genuine' }), count({ state: 'FINAL', outcome: 'unable_to_verify' }),
        count({ state: { in: ['CONSENT_REFUSED', 'WITHDRAWN'] } }), count({ state: { in: [...OPEN] } }), count({ state: 'IN_REVIEW' }),
      ]);
      const [t30, t60, v30, v60, f30, f60] = await Promise.all([
        count({ createdAt: { gte: d30 } }), count({ createdAt: { gte: d60, lt: d30 } }),
        count({ outcome: 'verified', state: 'FINAL', decidedAt: { gte: d30 } }), count({ outcome: 'verified', state: 'FINAL', decidedAt: { gte: d60, lt: d30 } }),
        count({ outcome: 'not_genuine', state: 'FINAL', decidedAt: { gte: d30 } }), count({ outcome: 'not_genuine', state: 'FINAL', decidedAt: { gte: d60, lt: d30 } }),
      ]);

      // 7-day trend: cumulative cases vs cumulative completed
      const since = new Date(now - 6 * 86_400_000); since.setUTCHours(0, 0, 0, 0);
      const recent = await tx.verificationCase.findMany({ where: { ...org, OR: [{ createdAt: { gte: since } }, { decidedAt: { gte: since } }] }, select: { createdAt: true, decidedAt: true, state: true } });
      const baseTotal = total - recent.filter((c) => c.createdAt >= since).length;
      const baseDone = verified + notGenuine + unable - recent.filter((c) => c.state === 'FINAL' && c.decidedAt && c.decidedAt >= since).length;
      const trend = Array.from({ length: 7 }, (_, i) => {
        const end = new Date(since.getTime() + (i + 1) * 86_400_000);
        return {
          d: new Date(since.getTime() + i * 86_400_000).toISOString().slice(5, 10),
          total: baseTotal + recent.filter((c) => c.createdAt < end && c.createdAt >= since).length,
          verified: baseDone + recent.filter((c) => c.state === 'FINAL' && c.decidedAt && c.decidedAt >= since && c.decidedAt < end).length,
        };
      });

      const events = await tx.auditEvent.findMany({
        where: { ...(scope.kind === 'tenant' ? { orgId: scope.orgId } : {}), action: { in: ['case.approved', 'batch.submitted', 'case.flagged', 'report.generated', 'case.mismatch', 'batch.uploaded', 'consent.given', 'case.reply'] } },
        orderBy: { id: 'desc' }, take: 6, select: { id: true, action: true, entityId: true, createdAt: true, after: true },
      });

      let topOrgs: Array<{ name: string; cases: number; completed: number }> = [];
      if (scope.kind === 'relyn') {
        const g = await tx.verificationCase.groupBy({ by: ['orgId'], _count: true, orderBy: { _count: { orgId: 'desc' } }, take: 5 });
        const done = await tx.verificationCase.groupBy({ by: ['orgId'], _count: true, where: { state: 'FINAL' } });
        const orgs = await tx.organization.findMany({ where: { id: { in: g.map((x) => x.orgId) } }, select: { id: true, name: true } });
        topOrgs = g.map((x) => ({ name: orgs.find((o) => o.id === x.orgId)?.name ?? '-', cases: x._count, completed: done.find((d) => d.orgId === x.orgId)?._count ?? 0 }));
      }
      return {
        scope: scope.kind,
        kpis: { total: { value: total, delta: pct(t30, t60) }, verified: { value: verified, delta: pct(v30, v60) }, flagged: { value: notGenuine + review, delta: pct(f30, f60) }, pending: { value: open, delta: 0 } },
        breakdown: { verified, notGenuine, unable, refused, open },
        trend,
        activities: events.map((e) => ({ id: e.id.toString(), action: e.action, entityId: e.entityId, at: e.createdAt })),
        topOrgs,
      };
    });
  }
}
