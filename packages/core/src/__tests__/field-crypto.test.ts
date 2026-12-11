import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FieldCrypto } from '../field-crypto';

const k1 = randomBytes(32).toString('base64');
const k2 = randomBytes(32).toString('base64');
const bi = randomBytes(32);

describe('FieldCrypto (AES-256-GCM)', () => {
  const c = new FieldCrypto('k1', `k1:${k1}`, bi);

  it('round-trips', () => {
    const blob = c.encrypt('1990123456789', 'subjects.nid:org1');
    expect(Buffer.from(blob).includes(Buffer.from('1990123456789'))).toBe(false);
    expect(c.decrypt(blob, 'subjects.nid:org1')).toBe('1990123456789');
  });

  it('uses a fresh IV each time', () => {
    expect(Buffer.from(c.encrypt('x', 'a')).equals(Buffer.from(c.encrypt('x', 'a')))).toBe(false);
  });

  it('fails when moved to another row/column (AAD)', () => {
    const blob = c.encrypt('secret', 'subjects.nid:org1');
    expect(() => c.decrypt(blob, 'subjects.nid:org2')).toThrow();
  });

  it('detects tampering', () => {
    const blob = c.encrypt('secret', 'a');
    blob[blob.length - 1] = blob[blob.length - 1]! ^ 1;
    expect(() => c.decrypt(blob, 'a')).toThrow();
  });

  it('decrypts old data after key rotation', () => {
    const old = c.encrypt('legacy', 'a');
    const rotated = new FieldCrypto('k2', `k1:${k1},k2:${k2}`, bi);
    expect(rotated.decrypt(old, 'a')).toBe('legacy');
  });

  it('blind index is deterministic and org-scoped', () => {
    expect(c.blindIndex('123', 'org1')).toBe(c.blindIndex(' 123 ', 'org1'));
    expect(c.blindIndex('123', 'org1')).not.toBe(c.blindIndex('123', 'org2'));
  });

  it('rejects bad keys', () => {
    expect(() => new FieldCrypto('k1', 'k1:abcd', bi)).toThrow();
  });
});
