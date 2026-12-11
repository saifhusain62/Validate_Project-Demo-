import { NextResponse, type NextRequest } from 'next/server';
import { beginLogin } from '@/lib/server/oidc';
import { destroySession } from '@/lib/server/session';
import { env } from '@/lib/server/env';

export async function GET(req: NextRequest) {
  if (env.devLogin) {
    // Local dev sign-in: the form lives on this site's home page
    await destroySession();
    return NextResponse.redirect(`${env.webUrl}/`);
  }
  const reauth = req.nextUrl.searchParams.get('reauth') === '1';
  if (reauth) {
    // Loop guard: only one forced re-authentication per 2 minutes
    if (req.cookies.get('vs_reauth')) {
      await destroySession();
      const res = NextResponse.redirect(`${env.webUrl}/?error=mfa`);
      res.cookies.delete('vs_reauth');
      return res;
    }
    await destroySession();
  }
  const res = NextResponse.redirect(await beginLogin(req.nextUrl.searchParams.get('returnTo') ?? '/dashboard', reauth));
  if (reauth) res.cookies.set('vs_reauth', '1', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 120, secure: env.secure });
  return res;
}
