import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiTags } from '@nestjs/swagger';
import { OUTCOME_LABELS } from '@validate/shared';
import { Public } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Public QR report check (M8). Shows ONLY report ID, organisation, outcome and
 * date — never personal data. 30 requests/min per IP.
 */
@ApiTags('verify')
@Public()
@Throttle({ ip: { limit: 30, ttl: 60_000 } })
@Controller('verify')
export class VerifyController {
  constructor(private readonly prisma: PrismaService) {}

  @Get(':token')
  async verify(@Param('token') token: string) {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new NotFoundException();
    const r = await this.prisma.relyn((tx) => tx.report.findUnique({
      where: { verifyToken: token },
      select: { id: true, version: true, sha256: true, generatedAt: true, supersededAt: true, orgId: true, case: { select: { outcome: true, decidedAt: true } } },
    }));
    if (!r) throw new NotFoundException();
    const org = await this.prisma.relyn((tx) => tx.organization.findUnique({ where: { id: r.orgId }, select: { name: true } }));
    const outcome = r.case?.outcome ?? null;
    return {
      reportId: r.id, version: r.version, organization: org?.name ?? '', outcome, outcomeLabel: outcome ? OUTCOME_LABELS[outcome] : null,
      date: r.case?.decidedAt ?? r.generatedAt, status: r.supersededAt ? 'superseded' : 'valid', sha256: r.sha256,
    };
  }
}
