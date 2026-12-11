'use server';
import { redirect } from 'next/navigation';
import { env } from '@/lib/server/env';
import { createSession } from '@/lib/server/session';

export type LoginState = { error?: string } | null;

/** Local development sign-in (AUTH_MODE=dev). Production uses the Keycloak redirect instead. */
export async function devLogin(_prev: LoginState, form: FormData): Promise<LoginState> {
  if (!env.devLogin) return { error: 'This sign-in form is turned off.' };
  const email = String(form.get('email') ?? '').trim();
  const password = String(form.get('password') ?? '');
  if (!email || !password) return { error: 'Enter your email and password.' };

  let res: Response;
  try {
    res = await fetch(`${env.apiUrl}/v1/auth/dev-login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }), cache: 'no-store',
    });
  } catch {
    return { error: 'Cannot reach the API (http://localhost:4000). Is `pnpm dev` running?' };
  }
  if (res.status === 401 || res.status === 412) {
    const m = (await res.json().catch(() => null)) as { message?: string } | null;
    return { error: m?.message ?? 'Wrong email or password.' };
  }
  if (res.status === 429) return { error: 'Too many attempts. Wait a minute and try again.' };
  if (!res.ok) return { error: `Sign-in failed (API ${res.status}). Check that the API is running with AUTH_MODE=dev.` };

  const t = (await res.json()) as { accessToken: string; expiresIn: number; sub: string; name: string; email: string };
  await createSession({
    accessToken: t.accessToken, refreshToken: '', idToken: '',
    accessExp: Math.floor(Date.now() / 1000) + t.expiresIn, sub: t.sub, name: t.name, email: t.email,
  });
  redirect('/dashboard');
}
