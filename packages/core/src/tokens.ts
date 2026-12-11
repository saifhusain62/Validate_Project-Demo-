import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const b64u = (b: Buffer) => b.toString('base64url');
export const sha256 = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');

/**
 * Consent link tokens are DERIVED from the link id with a server secret:
 *   token = HMAC(CONSENT_LINK_SECRET, linkId)
 * The database stores only sha256(token). The worker can rebuild the raw link
 * to send an SMS or reminder from the link id alone, so no job payload or log
 * ever carries the token.
 */
export function consentToken(secret: string, linkId: string): string {
  return b64u(createHmac('sha256', secret).update(`consent|${linkId}`).digest());
}
export const consentTokenHash = (token: string) => sha256(`consent|${token}`);

/** Random, unguessable token printed in the report QR code. */
export const newVerifyToken = () => b64u(randomBytes(24));

/**
 * Short-lived signed file URLs (build plan: expire in 5 minutes).
 * Format: <key-b64url>.<exp>.<sig>, served by GET /v1/files/:signed
 */
export function signFileKey(secret: string, key: string, ttlSeconds = 300, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + Math.min(ttlSeconds, 300);
  const k = b64u(Buffer.from(key, 'utf8'));
  const sig = b64u(createHmac('sha256', secret).update(`file|${k}|${exp}`).digest());
  return `${k}.${exp}.${sig}`;
}

export function verifySignedFileKey(secret: string, signed: string, now = Date.now()): string | null {
  const [k, expS, sig] = signed.split('.');
  if (!k || !expS || !sig) return null;
  const exp = Number(expS);
  if (!Number.isFinite(exp) || exp < Math.floor(now / 1000)) return null;
  const expected = Buffer.from(b64u(createHmac('sha256', secret).update(`file|${k}|${exp}`).digest()));
  const got = Buffer.from(sig);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  return Buffer.from(k, 'base64url').toString('utf8');
}
