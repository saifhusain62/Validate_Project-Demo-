import { describe, expect, it } from 'vitest';
import { createAdapters, InMemoryStorageAdapter, MockAiAdapter, MockKycAdapter, signWebhook, verifyWebhook } from '../index';

describe('mock adapters', () => {
  it('KYC mock is deterministic and labelled as mock', async () => {
    const k = new MockKycAdapter();
    const a = await k.verifyIdentity({ nid: '1234567890', dob: '1990-01-01', name: 'A' });
    expect(a.isMock).toBe(true);
    expect(a.match).toBe(true);
    expect((await k.verifyIdentity({ nid: '1234560000', dob: '1990-01-01', name: 'A' })).match).toBe(false);
  });

  it('AI mock flags forged fixtures and asks for re-upload on low quality', async () => {
    const ai = new MockAiAdapter();
    expect((await ai.analyse({ storageKey: 'x/forged.png', fileUrl: '' })).score).toBeGreaterThan(70);
    expect((await ai.analyse({ storageKey: 'x/blurry.png', fileUrl: '' })).quality).toBe('low');
  });

  it('storage is immutable and signed URLs are capped at 5 minutes', async () => {
    const s = new InMemoryStorageAdapter();
    await s.put({ key: 'a', body: Buffer.from('x'), contentType: 'image/png' });
    await expect(s.put({ key: 'a', body: Buffer.from('y'), contentType: 'image/png' })).rejects.toThrow(/immutable/);
    const url = await s.getSignedUrl({ key: 'a', method: 'GET', ttlSeconds: 9999 });
    const exp = Number(new URL(url.replace('memory://', 'http://h/')).searchParams.get('exp'));
    expect(exp - Date.now() / 1000).toBeLessThanOrEqual(301);
  });

  it('refuses mock providers in production', () => {
    expect(() => createAdapters({ NODE_ENV: 'production' })).toThrow(/not allowed in production/);
    expect(() => createAdapters({ NODE_ENV: 'development' })).not.toThrow();
  });
});

describe('webhook signatures', () => {
  const body = '{"messageId":"1","status":"delivered"}';
  it('accepts a valid signature', () => {
    expect(verifyWebhook('s3cret', body, signWebhook('s3cret', body))).toBe(true);
  });
  it('rejects tampering, wrong secret, missing and stale signatures', () => {
    expect(verifyWebhook('s3cret', body.replace('1', '2'), signWebhook('s3cret', body))).toBe(false);
    expect(verifyWebhook('other', body, signWebhook('s3cret', body))).toBe(false);
    expect(verifyWebhook('s3cret', body, undefined)).toBe(false);
    const old = signWebhook('s3cret', body, Math.floor(Date.now() / 1000) - 3600);
    expect(verifyWebhook('s3cret', body, old)).toBe(false);
  });
});

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EicarOnlyScanner, LocalFsStorage } from '../index';

describe('local storage + scanner', () => {
  it('stores immutable objects and rejects path traversal', async () => {
    const s = new LocalFsStorage(mkdtempSync(join(tmpdir(), 'vs-')));
    await s.put('org/a.png', Buffer.from('x'), 'image/png');
    expect((await s.get('org/a.png')).contentType).toBe('image/png');
    await expect(s.put('org/a.png', Buffer.from('y'), 'image/png')).rejects.toThrow(/immutable/);
    await expect(s.put('../etc/passwd', Buffer.from('y'), 'text/plain')).rejects.toThrow(/Invalid/);
  });
  it('dev scanner catches EICAR', async () => {
    const sc = new EicarOnlyScanner();
    expect((await sc.scan(Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'))).clean).toBe(false);
    expect((await sc.scan(Buffer.from('hello'))).clean).toBe(true);
  });
});
