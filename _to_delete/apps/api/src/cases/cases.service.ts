import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { assertTransition, TransitionError, type CaseState, type TransitionContext } from '@validate/shared';
import type { Prisma } from '@validate/database';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { Principal } from '../auth/principal';

export interface ListQuery { state?: CaseState; riskBand?: string; page: number; pageSize: number }

@Injectable()
export class CasesService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  list(orgId: string, q: ListQuery) {
    return this.prisma.tenant(orgId, async (tx) => {
      const where: Prisma.VerificationCaseWhereInput = { organizationId: orgId, state: q.state, riskBand: q.riskBand };
      const [items, total] = await Promise.all([
        tx.verificationCase.findMany({
          where,
          orderBy: [{ riskScore: 'desc' }, { createdAt: 'asc' }],
          skip: (q.page - 1) * q.pageSize,
          take: q.pageSize,
          // Only non-sensitive columns leave the API
          select: {
            id: true, caseNumber: true, state: true, riskScore: true, riskBand: true, outcome: true, createdAt: true,
            subject: { select: { employeeCode: true, fullNameEn: true } },
            certificate: { select: { level: true, issuer: { select: { name: true } } } },
          },
        }),
        tx.verificationCase.count({ where }),
      ]);
      return { items, total, page: q.page, pageSize: q.pageSize };
    });
  }

  async transition(orgId: string, caseId: string, to: CaseState, user: Principal, requestId?: string) {
    return this.prisma.tenant(orgId, async (tx) => {
      // organizationId in the WHERE as well as RLS → a guessed id from another tenant is "not found"
      const c = await tx.verificationCase.findFirst({ where: { id: caseId, organizationId: orgId } });
      if (!c) throw new NotFoundException();

      const ctx: TransitionContext = {
        actor: { kind: 'user', role: user.role, userId: user.userId! },
        hasIssuerResponseOrEvidence: (await tx.evidence.count({ where: { caseId } })) > 0,
        decisionProposedBy: (await tx.decision.findFirst({
          where: { caseId, status: 'PROPOSED' }, orderBy: { createdAt: 'desc' }, select: { proposedById: true },
        }))?.proposedById,
      };

      try {
        assertTransition(c.state as CaseState, to, ctx);
      } catch (e) {
        if (e instanceof TransitionError) throw new UnprocessableEntityException({ message: e.message, code: e.code });
        throw e;
      }

      // Optimistic lock: fails if someone else moved the case meanwhile
      const updated = await tx.verificationCase.updateMany({
        where: { id: caseId, organizationId: orgId, version: c.version },
        data: { state: to, version: { increment: 1 } },
      });
      if (updated.count !== 1) throw new ConflictException('Case was modified by someone else; reload and retry');

      await this.audit.record(tx, {
        organizationId: orgId, actorId: user.userId, actorRole: user.role,
        action: 'CASE_TRANSITION', entityType: 'verification_case', entityId: caseId,
        metadata: { from: c.state, to }, requestId,
      });
      return { id: caseId, state: to, version: c.version + 1 };
    });
  }
}
