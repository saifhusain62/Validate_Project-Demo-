import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { ZodPipe } from '../common/zod.pipe';
import { UsersService } from './users.service';

export const inviteSchema = z.object({
  email: z.string().email().max(200),
  name: z.string().trim().min(2).max(120),
  role: z.enum(['ORG_ADMIN', 'HR_OPERATOR', 'AUDITOR', 'ANALYST', 'RELYN_ADMIN']),
});

/** Org admin: manage their organisation's users (M1). */
@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermissions('user:manage')
  list(@CurrentUser() u: Principal) { return this.users.list(u.orgId); }

  @Post()
  @RequirePermissions('user:manage')
  invite(@CurrentUser() u: Principal, @Body(new ZodPipe(inviteSchema)) b: z.infer<typeof inviteSchema>) {
    return this.users.invite(u, { ...b, orgId: u.orgId });
  }

  @Patch(':id/deactivate')
  @RequirePermissions('user:manage')
  deactivate(@CurrentUser() u: Principal, @Param('id', ParseUUIDPipe) id: string) { return this.users.deactivate(u, id); }
}
