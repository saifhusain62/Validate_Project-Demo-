import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export interface RequestContext { requestId: string; ip?: string; userAgent?: string; auditWrites: number }

export const requestContext = new AsyncLocalStorage<RequestContext>();

/** IPs in the audit log are stored salted-hashed by default; raw IP only where policy requires it. */
export const hashIp = (ip: string | undefined, salt: string) => (ip ? createHash('sha256').update(`${salt}|${ip}`).digest('hex').slice(0, 32) : undefined);

export function requestContextMiddleware(req: Request, res: Response, next: NextFunction) {
  const incoming = req.header('x-request-id');
  const requestId = incoming && /^[a-zA-Z0-9-]{8,64}$/.test(incoming) ? incoming : randomUUID();
  res.setHeader('x-request-id', requestId);
  (req as Request & { id: string }).id = requestId;
  requestContext.run(
    { requestId, ip: req.ip, userAgent: req.header('user-agent')?.slice(0, 256), auditWrites: 0 },
    () => next(),
  );
}
