import 'server-only';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { env } from './env';
import { readSession } from './session';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

async function forwardHeaders(): Promise<Record<string, string>> {
  const h = await headers();
  const out: Record<string, string> = {};
  const ua = h.get('user-agent'); if (ua) out['user-agent'] = ua.slice(0, 256);
  const xff = h.get('x-forwarded-for') ?? h.get('x-real-ip'); if (xff) out['x-forwarded-for'] = xff;
  return out;
}

/** Calls the API as the signed-in user. 401 → back to sign-in. */
export async function api<T = unknown>(path: string, init: RequestInit & { public?: boolean } = {}): Promise<T> {
  const h: Record<string, string> = { ...(await forwardHeaders()), ...(init.headers as Record<string, string> | undefined) };
  if (!init.public) {
    const s = await readSession();
    if (!s) redirect('/auth/login');
    h.authorization = `Bearer ${s.accessToken}`;
  }
  if (init.body && !(init.body instanceof FormData) && !h['content-type']) h['content-type'] = 'application/json';
  const res = await fetch(`${env.apiUrl}${path}`, { ...init, headers: h, cache: 'no-store' });
  const text = await res.text();
  if (res.status === 401 && !init.public) {
    // First sign-in after setting up the authenticator carries no "otp" proof yet → ask for one more
    // sign-in with the new code. Any other 401 ends the session (no silent re-login loop).
    if (text.includes('Two-factor')) redirect('/auth/login?reauth=1');
    redirect('/auth/logout-local?error=access');
  }
  const body = text && (res.headers.get('content-type') ?? '').includes('json') ? JSON.parse(text) : text;
  if (!res.ok) throw new ApiError(res.status, typeof body === 'object' && body?.message ? String(body.message) : `Request failed (${res.status})`, body?.code);
  return body as T;
}

export const apiJson = <T>(path: string, method: string, data?: unknown, opts: { public?: boolean } = {}) =>
  api<T>(path, { method, body: data === undefined ? undefined : JSON.stringify(data), ...opts });

export async function apiRaw(path: string): Promise<Response> {
  const s = await readSession();
  if (!s) redirect('/auth/login');
  return fetch(`${env.apiUrl}${path}`, { headers: { authorization: `Bearer ${s.accessToken}`, ...(await forwardHeaders()) }, cache: 'no-store' });
}

/** Server actions return this shape so forms can show errors inline. */
export type ActionResult<T = unknown> = { ok: true; data?: T; message?: string } | { ok: false; error: string };
export async function act<T>(fn: () => Promise<T>, message?: string): Promise<ActionResult<T>> {
  try { return { ok: true, data: await fn(), message }; }
  catch (e) {
    if (e && typeof e === 'object' && 'digest' in e && String((e as { digest: string }).digest).startsWith('NEXT_REDIRECT')) throw e;
    return { ok: false, error: e instanceof ApiError ? e.message : 'Something went wrong. Please try again.' };
  }
}
