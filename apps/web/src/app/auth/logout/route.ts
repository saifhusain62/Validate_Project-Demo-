import { NextResponse } from 'next/server';
import { destroySession } from '@/lib/server/session';
import { logoutUrl } from '@/lib/server/oidc';
import { env } from '@/lib/server/env';

/** POST only, so a third-party page cannot sign users out with a link. */
export async function POST() {
  const s = await destroySession();
  if (env.devLogin) return NextResponse.redirect(`${env.webUrl}/`, 303);
  return NextResponse.redirect(logoutUrl(s?.idToken), 303);
}
