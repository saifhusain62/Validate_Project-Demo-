import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { tap } from 'rxjs';
import { requestContext } from '../common/request-context';
import { IS_PUBLIC } from '../auth/decorators';

export const SKIP_AUDIT_CHECK = 'skipAuditCheck';

/**
 * Safety net for "audit event writer used by every mutation": any successful
 * POST/PUT/PATCH/DELETE that wrote no audit event is reported. In test it
 * throws, so a missing audit call fails CI instead of slipping into production.
 */
@Injectable()
export class AuditRequiredInterceptor implements NestInterceptor {
  private readonly logger = new Logger('Audit');
  constructor(private readonly reflector: Reflector) {}

  intercept(ctx: ExecutionContext, next: CallHandler) {
    const req = ctx.switchToHttp().getRequest();
    const mutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_AUDIT_CHECK, [ctx.getHandler(), ctx.getClass()])
      || (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]) && req.method === 'GET');
    return next.handle().pipe(tap(() => {
      if (!mutating || skip) return;
      if ((requestContext.getStore()?.auditWrites ?? 0) === 0) {
        const msg = `Mutation without audit event: ${req.method} ${req.route?.path}`;
        if (process.env.NODE_ENV === 'test') throw new Error(msg);
        this.logger.error(msg);
      }
    }));
  }
}
