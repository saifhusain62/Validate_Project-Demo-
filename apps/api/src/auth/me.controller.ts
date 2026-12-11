import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLE_PERMISSIONS } from '@validate/shared';
import { AnySignedIn, CurrentUser } from './decorators';
import type { Principal } from './principal';
import { PrismaService } from '../prisma/prisma.service';

@ApiTags('auth')
@ApiBearerAuth()
@Controller('me')
export class MeController {
  constructor(private readonly prisma: PrismaService) {}

  /** The web app builds role-specific navigation from this. */
  @Get()
  @AnySignedIn()
  async me(@CurrentUser() u: Principal) {
    const org = u.orgId ? await this.prisma.tenant(u.orgId, (tx) => tx.organization.findUnique({ where: { id: u.orgId! }, select: { name: true } })) : null;
    return { role: u.role, orgId: u.orgId, orgName: org?.name ?? null, permissions: ROLE_PERMISSIONS[u.role] };
  }
}
