import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Role as SharedRole } from '@validate/shared';
type Role = Exclude<SharedRole, 'EMPLOYEE'>;
import { KeycloakAdminService } from '../infra/keycloak-admin.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { Principal } from '../auth/principal';
import { actorOf } from '../common/actor';

const CUSTOMER_ROLES: Role[] = ['ORG_ADMIN', 'HR_OPERATOR', 'AUDITOR'];
const RELYN_STAFF: Role[] = ['ANALYST', 'RELYN_ADMIN'];

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService, private readonly kc: KeycloakAdminService, private readonly audit: AuditService) {}

  list(orgId: string | null) {
    return this.prisma.relyn((tx) => tx.user.findMany({
      where: { orgId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, email: true, role: true, status: true, createdAt: true },
    }));
  }

  /**
   * Invite: creates the identity-provider account (temporary password, forced
   * password change + two-factor set-up) and our users row. The temporary
   * password is returned ONCE to the inviter and never stored or logged.
   */
  async invite(by: Principal, input: { email: string; name: string; role: Role; orgId: string | null }) {
    const allowed = by.role === 'RELYN_ADMIN' ? (input.orgId ? CUSTOMER_ROLES : RELYN_STAFF) : CUSTOMER_ROLES;
    if (!allowed.includes(input.role)) throw new ForbiddenException('Role not allowed here');
    if (by.role === 'ORG_ADMIN' && input.orgId !== by.orgId) throw new ForbiddenException();
    const [firstName, ...rest] = input.name.trim().split(/\s+/);
    const { authUserId, tempPassword } = await this.kc.inviteUser({
      email: input.email.toLowerCase(), firstName: firstName ?? input.name, lastName: rest.join(' ') || '-', role: input.role, orgId: input.orgId,
    });
    const user = await this.prisma.relyn(async (tx) => {
      const u = await tx.user.create({ data: { authUserId, orgId: input.orgId, role: input.role, name: input.name.trim(), email: input.email.toLowerCase(), status: 'invited' } });
      await this.audit.record(tx, { orgId: input.orgId, ...actorOf(by), action: 'user.invited', entityType: 'user', entityId: u.id, after: { role: u.role, status: u.status, email: u.email } });
      return u;
    });
    return { id: user.id, email: user.email, role: user.role, status: user.status, tempPassword };
  }

  /** Deactivated users are rejected on their very next request (the API checks status every time). */
  async deactivate(by: Principal, userId: string) {
    const user = await this.prisma.relyn(async (tx) => {
      const u = await tx.user.findUnique({ where: { id: userId } });
      if (!u) throw new NotFoundException();
      if (by.role === 'ORG_ADMIN' && u.orgId !== by.orgId) throw new NotFoundException(); // other org → 404
      if (by.role === 'RELYN_ADMIN' && u.orgId === null && !RELYN_STAFF.includes(u.role)) throw new NotFoundException();
      if (u.id === by.userId) throw new ForbiddenException('You cannot deactivate yourself');
      const updated = await tx.user.update({ where: { id: u.id }, data: { status: 'deactivated' } });
      await this.audit.record(tx, { orgId: u.orgId, ...actorOf(by), action: 'user.deactivated', entityType: 'user', entityId: u.id, before: { status: u.status }, after: { status: updated.status } });
      return updated;
    });
    await this.kc.disableUser(user.authUserId).catch(() => undefined); // DB status already blocks access
    return { id: user.id, status: user.status };
  }
}
