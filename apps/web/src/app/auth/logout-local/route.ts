import { NextResponse, type NextRequest } from 'next/server';
import { destroySession } from '@/lib/server/session';
import { env } from '@/lib/server/env';

/** Ends the local session after the API refused the token (e.g. deactivated account) — no silent re-login. */
export async function GET(req: NextRequest) {
  await destroySession();
  const err = req.nextUrl.searchParams.get('error') === 'access' ? 'access' : 'login';
  return NextResponse.redirect(`${env.webUrl}/?error=${err}`);
}
