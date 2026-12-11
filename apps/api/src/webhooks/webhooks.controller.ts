import { Body, Controller, Headers, Param, Post, Req, UnauthorizedException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { verifyWebhook } from '@validate/adapters';
import { Public } from '../auth/decorators';
import { loadConfig } from '../common/config';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

/** Provider callbacks. Anything with a bad or stale signature is rejected (build plan). */
@ApiTags('webhooks')
@Public()
@Controller('webhooks')
export class WebhooksController {
  private readonly secrets = loadConfig().webhookSecrets;
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Post(':provider')
  async receive(@Param('provider') provider: string, @Headers('x-signature') sig: string | undefined, @Req() req: RawBodyRequest<Request>, @Body() body: Record<string, unknown>) {
    const secret = provider === 'kyc' ? this.secrets.kyc : provider === 'sms' ? this.secrets.sms : null;
    if (!secret || !req.rawBody || !verifyWebhook(secret, req.rawBody.toString('utf8'), sig)) throw new UnauthorizedException();
    // Store only a reference and status — never the provider's full payload
    const ref = String(body.messageId ?? body.ref ?? '').slice(0, 120);
    await this.prisma.relyn((tx) => this.audit.record(tx, { orgId: null, actorType: 'provider', actorId: provider, action: `webhook.${provider}`, entityType: 'provider_ref', entityId: ref || 'unknown', after: { status: String(body.status ?? '').slice(0, 40) } }));
    return { ok: true };
  }
}
