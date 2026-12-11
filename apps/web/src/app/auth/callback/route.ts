import { NextResponse, type NextRequest } from 'next/server';
import { completeLogin } from '@/lib/server/oidc';
import { createSession } from '@/lib/server/session';
import { env } from '@/lib/server/env';

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('code'), state = req.nextUrl.searchParams.get('state');
  if (!code || !state) return NextResponse.redirect(`${env.webUrl}/?error=login`);
  try {
    const { session, returnTo } = await completeLogin(code, state);
    await createSession(session);
    const res = NextResponse.redirect(`${env.webUrl}${returnTo}`);
    return res;
  } catch {
    return NextResponse.redirect(`${env.webUrl}/?error=login`);
  }
}
