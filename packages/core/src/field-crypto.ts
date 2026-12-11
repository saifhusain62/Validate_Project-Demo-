import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * AES-256-GCM field-level encryption with a key ring.
 * Ciphertext layout (Buffer):  [1 byte version][1 byte keyIdLen][keyId][12 byte IV][16 byte tag][ciphertext]
 * - Random 96-bit IV per value (never reused)
 * - Auth tag detects tampering
 * - AAD binds ciphertext to its column + row owner, so a value copied into
 *   another row/column fails to decrypt.
 * - keyId embedded → old data still decrypts after key rotation.
 */
export class FieldCrypto {
  private readonly keys = new Map<string, Buffer>();

  constructor(
    private readonly activeKeyId: string,
    keyRing: string, // "k1:base64,k2:base64"
    private readonly blindIndexKey: Buffer,
  ) {
    for (const part of keyRing.split(',')) {
      const [id, b64] = part.split(':');
      if (!id || !b64) throw new Error('Malformed key ring');
      const key = Buffer.from(b64, 'base64');
      if (key.length !== 32) throw new Error(`Key ${id} must be 32 bytes`);
      this.keys.set(id, key);
    }
    if (!this.keys.has(activeKeyId)) throw new Error('Active key id not in key ring');
    if (blindIndexKey.length !== 32) throw new Error('Blind index key must be 32 bytes');
  }

  encrypt(plaintext: string, aad: string): Uint8Array<ArrayBuffer> {
    const key = this.keys.get(this.activeKeyId)!;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(aad, 'utf8'));
    const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    const kid = Buffer.from(this.activeKeyId, 'utf8');
    return new Uint8Array(Buffer.concat([Buffer.from([1, kid.length]), kid, iv, tag, ct]));
  }

  decrypt(input: Uint8Array, aad: string): string {
    const blob = Buffer.from(input);
    if (blob[0] !== 1) throw new Error('Unsupported ciphertext version');
    const kidLen = blob[1]!;
    const kid = blob.subarray(2, 2 + kidLen).toString('utf8');
    const key = this.keys.get(kid);
    if (!key) throw new Error('Unknown key id');
    const off = 2 + kidLen;
    const iv = blob.subarray(off, off + 12);
    const tag = blob.subarray(off + 12, off + 28);
    const ct = blob.subarray(off + 28);
    const d = createDecipheriv('aes-256-gcm', key, iv);
    d.setAAD(Buffer.from(aad, 'utf8'));
    d.setAuthTag(tag);
    return Buffer.concat([d.update(ct), d.final()]).toString('utf8');
  }

  /** Deterministic HMAC so we can find "same NID" without decrypting. Scoped per org. */
  blindIndex(value: string, scope: string): string {
    return createHmac('sha256', this.blindIndexKey).update(`${scope}|${value.trim()}`).digest('hex');
  }

  static safeEqual(a: string, b: string): boolean {
    const ba = Buffer.from(a), bb = Buffer.from(b);
    return ba.length === bb.length && timingSafeEqual(ba, bb);
  }
}
