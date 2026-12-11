/**
 * Rate-limit trackers (build plan): 60/min per signed-in user, 10/min per consent
 * token, 30/min per IP on the public verify page — plus a 300/min per-IP ceiling
 * so forged or junk tokens cannot dodge the limit by changing the subject.
 * The in-memory store is replaced with a Redis store in sprint 1 (multiple API instances).
 */
export function userOrTokenTracker(req: Record<string, any>): string {
  if (typeof req.params?.token === 'string') return `consent:${req.params.token.slice(0, 64)}`;
  const auth: string | undefined = req.headers?.authorization;
  if (auth?.startsWith('Bearer ')) {
    try {
      const payload = JSON.parse(Buffer.from(auth.split('.')[1] ?? '', 'base64url').toString('utf8'));
      if (typeof payload.sub === 'string') return `user:${payload.sub}`;
    } catch { /* fall through */ }
  }
  return `ip:${req.ip}`;
}

export const ipTracker = (req: Record<string, any>): string => `ip:${req.ip}`;
