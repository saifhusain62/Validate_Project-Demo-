import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '@validate/database';
import { CaseConflictError, CaseNotFoundError, transitionCase, TransitionError, type TransitionRequest } from '@validate/core';
import { loadConfig } from '../common/config';
import { hashIp, requestContext } from '../common/request-context';

/** HTTP wrapper around the shared state machine executor. */
@Injectable()
export class WorkflowService {
  private readonly salt = loadConfig().ipHashSalt;

  async transition(tx: Prisma.TransactionClient, req: TransitionRequest) {
    const ctx = requestContext.getStore();
    try {
      const r = await transitionCase(tx, req, { ipHash: hashIp(ctx?.ip, this.salt), userAgent: ctx?.userAgent, requestId: ctx?.requestId });
      if (ctx) ctx.auditWrites++;
      return r;
    } catch (e) {
      if (e instanceof CaseNotFoundError) throw new NotFoundException();
      if (e instanceof CaseConflictError) throw new ConflictException(e.message);
      if (e instanceof TransitionError) throw new UnprocessableEntityException({ message: e.message, code: e.code });
      throw e;
    }
  }
}
