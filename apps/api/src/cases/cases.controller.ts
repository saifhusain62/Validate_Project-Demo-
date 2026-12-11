import { Controller, Get, NotFoundException, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { customerVisibleOutcome, type CaseState, type Outcome } from '@validate/shared';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { orgFilter, scopeOf } from '../auth/tenant';
import { PrismaService } from '../prisma/prisma.service';

/** Customer view of a case. Proposed (unapproved) outcomes are never shown. */
@ApiTags('cases')
@ApiBearerAuth()
@Controller('cases')
export class CasesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get(':id')
  @RequirePermissions('report:read')
  async get(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string) {
    const scope = scopeOf(u);
    const c = await this.prisma.scoped(scope, (tx) => tx.verificationCase.findFirst({
      where: { id, ...orgFilter(scope) },
      select: { id: true, state: true, outcome: true, outcomeReason: true, decidedAt: true,
        certificate: { select: { level: true, passingYear: true, issuer: { select: { nameEn: true } } } } },
    }));
    if (!c) throw new NotFoundException(); // other org's id → 404, same as a non-existent id
    const outcome = customerVisibleOutcome(c.state as CaseState, c.outcome as Outcome | null);
    return { id: c.id, status: outcome ? 'completed' : 'in_progress', outcome, outcomeReason: outcome ? c.outcomeReason : null, decidedAt: outcome ? c.decidedAt : null, certificate: c.certificate };
  }
}
