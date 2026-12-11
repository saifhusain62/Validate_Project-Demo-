import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { loadConfig } from '../common/config';
import { PrismaService } from '../prisma/prisma.service';
import { IS_PUBLIC } from './decorators';
import { principalFromClaims, PrincipalError } from './principal';
import { DEV_ISSUER } from './dev-auth.controller';
import { writeAudit } from '@validate/core';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly cfg = loadConfig().auth;
  private readonly jwks = createRemoteJWKSet(new URL(this.cfg.jwksUri));
  private readonly devKey = new TextEncoder().encode(this.cfg.devSecret);

  constructor(private readonly reflector: Reflector, private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException();

    try {
      const token = header.slice(7);
      const { payload } = this.cfg.mode === 'dev'
        // Local development only (config refuses AUTH_MODE=dev in production): tokens from POST /v1/auth/dev-login
        ? await jwtVerify(token, this.devKey, { issuer: DEV_ISSUER, audience: this.cfg.audience, algorithms: ['HS256'], clockTolerance: 5 })
        : await jwtVerify(token, this.jwks, { issuer: this.cfg.issuer, audience: this.cfg.audience, algorithms: ['RS256'], clockTolerance: 5 });
      const principal = principalFromClaims(payload as Record<string, unknown>, { requireMfa: this.cfg.requireMfa });

      // The token alone is not enough: the user must exist and be active in OUR
      // database, checked on every request → deactivation takes effect at once
      // (build plan M1: "loses access within 1 minute").
      const user = await this.prisma.relyn(async (tx) => {
        const u = await tx.user.findUnique({ where: { authUserId: principal.authUserId } });
        if (!u || u.status === 'deactivated' || u.role !== principal.role || u.orgId !== principal.orgId) return null;
        if (u.status === 'invited') {
          // First successful sign-in: the identity provider has already forced a new password (+ two-factor when required)
          await tx.user.update({ where: { id: u.id }, data: { status: 'active' } });
          await writeAudit(tx, { orgId: u.orgId, actorType: 'user', actorId: u.id, action: 'user.activated', entityType: 'user', entityId: u.id, before: { status: 'invited' }, after: { status: 'active' } });
        }
        return u;
      });
      if (!user) throw new PrincipalError('Account not active');
      req.user = { ...principal, userId: user.id };
      return true;
    } catch (e) {
      // Generic message: don't reveal whether token, account or org failed. 2FA is the one hint we give.
      const mfa = e instanceof PrincipalError && e.message.startsWith('Two-factor');
      throw new UnauthorizedException(mfa ? 'Two-factor authentication required' : 'Unauthorized');
    }
  }
}
