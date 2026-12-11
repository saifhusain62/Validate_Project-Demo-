import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';

/**
 * Never leaks stack traces, SQL, or internal messages to clients.
 * Logs only the error class + request id (no bodies, no PII).
 */
@Catch()
export class SafeExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { id?: string }>();
    const status = exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;

    let message = 'Internal error';
    let code: string | undefined;
    if (exception instanceof HttpException && status < 500) {
      const body = exception.getResponse();
      if (typeof body === 'string') message = body;
      else if (typeof body === 'object' && body) {
        message = String((body as Record<string, unknown>).message ?? message);
        code = (body as Record<string, unknown>).code as string | undefined;
      }
    } else {
      this.logger.error(`${(exception as Error)?.name ?? 'Error'} request=${req.id}`);
    }
    res.status(status).json({ statusCode: status, message, code, requestId: req.id });
  }
}
