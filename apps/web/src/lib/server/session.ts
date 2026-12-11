import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { env } from './env';
import { redis } from './redis';
import { refreshTokens } from './oidc';

export const SESSION_COOKIE = 'vs_sid';
const IDLE_SECONDS = 30 * 60; // build plan: sessions expire after 30 minutes idle

export interface Session { accessToken: string; refreshToken: string; idToken: string; accessExp: number; sub: string; name: string; email: string }

const key = (sid: string) => `session:${createHash('sha256').update(sid).digest('hex')}`;

/** Server-side session store. The browser only holds a random id in an httpOnly cookie. */
export async function createSession(s: Session) {
  const sid = randomBytes(32).toString('base64url');
  await redis.set(key(sid), JSON.stringify(s), 'EX', IDLE_SECONDS);
  (await cookies()).set(SESSION_COOKIE, sid, { httpOnly: true, secure: env.secure, sameSite: 'lax', path: '/', maxAge: IDLE_SECONDS });
}

export async function readSession(): Promise<Session | null> {
  const sid = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!sid) return null;
  const raw = await redis.get(key(sid));
  if (!raw) return null;
  let s = JSON.parse(raw) as Session;
  if (s.accessExp * 1000 < Date.now() + 30_000) {
    const t = s.refreshToken ? await refreshTokens(s.refreshToken).catch(() => null) : null;
    if (!t) { await redis.del(key(sid)); return null; }
    s = { ...s, ...t };
  }
  await redis.set(key(sid), JSON.stringify(s), 'EX', IDLE_SECONDS); // sliding idle timeout
  return s;
}

export async function requireSession(): Promise<Session> {
  const s = await readSession();
  if (!s) redirect('/auth/login');
  return s;
}

export async function destroySession(): Promise<Session | null> {
  const jar = await cookies();
  const sid = jar.get(SESSION_COOKIE)?.value;
  if (!sid) return null;
  const raw = await redis.get(key(sid));
  await redis.del(key(sid));
  jar.delete(SESSION_COOKIE);
  return raw ? (JSON.parse(raw) as Session) : null;
}
