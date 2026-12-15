import { Body, Controller, HttpCode, NotFoundException, Post, PreconditionFailedException, UnauthorizedException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { SignJWT } from 'jose';
import { timingSafeEqual } from 'node:crypto';
import { loadConfig } from '../common/config';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from './decorators';

export const DEV_ISSUER = 'validate-dev-login';
const TOKEN_HOURS = 12;

const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * LOCAL DEVELOPMENT ONLY (AUTH_MODE=dev; the API refuses to start with it in production).
 * Email + the shared dev password → a short-lived signed token for that user, so the
 * app can be used without running Keycloak. Every other check (active user, role,
 * organisation, permissions, tenant isolation) still applies on each request.
 */
@ApiTags('auth')
@Controller('auth')
export class DevAuthController {
  private readonly cfg = loadConfig().auth;
  constructor(private readonly prisma: PrismaService) {}

  @Post('dev-login')
  @Public()
  @HttpCode(200)
  @Throttle({ ip: { limit: 10, ttl: 60_000 } })
  async login(@Body() body: { email?: unknown; password?: unknown }) {
    if (this.cfg.mode !== 'dev') throw new NotFoundException();
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    // Local dev only, so the messages say exactly what is wrong.
    if (!email || !same(password, this.cfg.devPassword)) throw new UnauthorizedException('Wrong password (see DEV_LOGIN_PASSWORD in .env)');

    let user;
    try {
      user = await this.prisma.relyn((tx) => tx.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } }));
    } catch (e) {
      const err = e as { code?: string; name?: string; message?: string; cause?: { originalMessage?: string; kind?: string } };
      const code = [err.code ?? err.name, err.cause?.kind, err.cause?.originalMessage ?? err.message?.split('\n').pop()].filter(Boolean).join(': ').slice(0, 200);
      throw new PreconditionFailedException(`Database is not ready (${code}). Run \`pnpm db:reset\` and restart \`pnpm dev\`.`);
    }
    if (user && user.authUserId.startsWith('system:')) throw new UnauthorizedException('This is a system account and cannot sign in');
    if (!user) throw new UnauthorizedException('No user with this email in the database. Run `pnpm db:reset` to add the demo users.');
    if (user.status === 'deactivated') throw new UnauthorizedException('This account is deactivated');

    const token = await new SignJWT({
      realm_access: { roles: [user.role] },
      ...(user.orgId ? { org_id: user.orgId } : {}),
      amr: ['pwd'], name: user.name, email: user.email,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.authUserId).setIssuer(DEV_ISSUER).setAudience(this.cfg.audience)
      .setIssuedAt().setExpirationTime(`${TOKEN_HOURS}h`)
      .sign(new TextEncoder().encode(this.cfg.devSecret));
    return { accessToken: token, expiresIn: TOKEN_HOURS * 3600, sub: user.authUserId, name: user.name, email: user.email };
  }
}
