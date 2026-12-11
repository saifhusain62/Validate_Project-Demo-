import { Injectable } from '@nestjs/common';
import type { Prisma } from '@validate/database';
import { writeAudit, type AuditInput } from '@validate/core';
import { loadConfig } from '../common/config';
import { hashIp, requestContext } from '../common/request-context';

export type { AuditInput };

/** Nest wrapper around the shared audit writer; adds request metadata (hashed IP, user agent, request id). */
@Injectable()
export class AuditService {
  private readonly salt = loadConfig().ipHashSalt;

  async record(tx: Prisma.TransactionClient, input: AuditInput) {
    const ctx = requestContext.getStore();
    await writeAudit(tx, input, { ipHash: hashIp(ctx?.ip, this.salt), userAgent: ctx?.userAgent, requestId: ctx?.requestId });
    if (ctx) ctx.auditWrites++;
  }
}
