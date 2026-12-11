import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify, decodeJwt } from 'jose';
import { env } from './env';
import { redis } from './redis';

const b64u = (b: Buffer) => b.toString('base64url');
const endpoints = () => ({
  auth: `${env.issuer}/protocol/openid-connect/auth`,
  token: `${env.issuer}/protocol/openid-connect/token`,
  logout: `${env.issuer}/protocol/openid-connect/logout`,
  jwks: `${env.issuer}/protocol/openid-connect/certs`,
});
let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

/** Authorization Code + PKCE (S256) + state + nonce. Nothing secret reaches the browser. */
export async function beginLogin(returnTo = '/dashboard', reauth = false) {
  const state = b64u(randomBytes(24)), nonce = b64u(randomBytes(24)), verifier = b64u(randomBytes(48));
  const challenge = b64u(createHash('sha256').update(verifier).digest());
  const safeReturn = returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/dashboard';
  await redis.set(`oidc:${state}`, JSON.stringify({ verifier, nonce, returnTo: safeReturn }), 'EX', 600);
  const p = new URLSearchParams({
    client_id: env.clientId, response_type: 'code', scope: 'openid profile email', redirect_uri: `${env.webUrl}/auth/callback`,
    state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
    ...(reauth ? { prompt: 'login', max_age: '0' } : {}),
  });
  return `${endpoints().auth}?${p}`;
}

interface TokenResponse { access_token: string; refresh_token: string; id_token: string; expires_in: number }

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(endpoints().token, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: env.clientId, ...body }), cache: 'no-store' });
  if (!res.ok) throw new Error(`token endpoint ${res.status}`);
  return (await res.json()) as TokenResponse;
}

export async function completeLogin(code: string, state: string) {
  const raw = await redis.getdel(`oidc:${state}`);
  if (!raw) throw new Error('Unknown or expired login state');
  const { verifier, nonce, returnTo } = JSON.parse(raw) as { verifier: string; nonce: string; returnTo: string };
  const t = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: `${env.webUrl}/auth/callback`, code_verifier: verifier });
  jwks ??= createRemoteJWKSet(new URL(endpoints().jwks));
  const { payload } = await jwtVerify(t.id_token, jwks, { issuer: env.issuer, audience: env.clientId });
  if (payload.nonce !== nonce) throw new Error('Nonce mismatch');
  return {
    returnTo,
    session: {
      accessToken: t.access_token, refreshToken: t.refresh_token, idToken: t.id_token,
      accessExp: Math.floor(Date.now() / 1000) + t.expires_in, sub: String(payload.sub),
      name: String(payload.name ?? payload.preferred_username ?? ''), email: String(payload.email ?? ''),
    },
  };
}

export async function refreshTokens(refreshToken: string) {
  const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken });
  return { accessToken: t.access_token, refreshToken: t.refresh_token, idToken: t.id_token ?? '', accessExp: decodeJwt(t.access_token).exp ?? Math.floor(Date.now() / 1000) + t.expires_in };
}

export function logoutUrl(idToken?: string) {
  const p = new URLSearchParams({ client_id: env.clientId, post_logout_redirect_uri: `${env.webUrl}/` });
  if (idToken) p.set('id_token_hint', idToken);
  return `${endpoints().logout}?${p}`;
}
