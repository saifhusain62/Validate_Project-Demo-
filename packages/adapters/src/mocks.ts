import { createHash, randomUUID } from 'node:crypto';
import type {
  AiAdapter, EmailAdapter, IssuerLookupAdapter, KycAdapter, PaymentAdapter, PdfAdapter, SmsAdapter, StorageAdapter,
} from './types';

const h = (s: string) => createHash('sha256').update(s).digest();

/**
 * Deterministic test fixtures:
 *  - NID ending 0000 → no match
 *  - NID ending 1111 → provider returns a different name (tests name matching)
 *  - anything else   → match
 */
export class MockKycAdapter implements KycAdapter {
  async verifyIdentity({ nid, name }: { nid: string; dob: string; name: string }) {
    const tail = nid.slice(-4);
    const match = tail !== '0000';
    return {
      provider: 'mock-kyc', isMock: true, match,
      score: match ? (tail === '1111' ? 60 : 98) : 0,
      ref: `MOCK-KYC-${h(nid).toString('hex').slice(0, 12)}`,
      providerName: tail === '1111' ? 'Someone Else' : name,
    };
  }
}

export class MockSmsAdapter implements SmsAdapter {
  readonly sent: Array<{ to: string; templateId: string }> = [];
  async send(i: { to: string; templateId: string; vars: Record<string, string> }) {
    this.sent.push({ to: i.to, templateId: i.templateId }); // never log vars: they contain the consent link
    return { provider: 'mock-sms', isMock: true, messageId: randomUUID() };
  }
}

export class MockEmailAdapter implements EmailAdapter {
  readonly sent: Array<{ to: string; template: string }> = [];
  async send(i: { to: string; template: string; vars: Record<string, string> }) {
    this.sent.push({ to: i.to, template: i.template });
    return { provider: 'mock-email', isMock: true, messageId: randomUUID() };
  }
}

/**
 * Mock AI: deterministic score from the storage key so tests are repeatable.
 * Keys containing "forged" score 92 with flags; "blurry" → low quality.
 */
export class MockAiAdapter implements AiAdapter {
  async analyse({ storageKey }: { storageKey: string; fileUrl: string }) {
    if (storageKey.includes('blurry')) return { provider: 'mock-ai', isMock: true, score: 0, flags: ['low_image_quality'], modelVersion: 'mock-0', quality: 'low' as const };
    if (storageKey.includes('forged')) return { provider: 'mock-ai', isMock: true, score: 92, flags: ['edited_text', 'font_mismatch'], modelVersion: 'mock-0', quality: 'ok' as const };
    return { provider: 'mock-ai', isMock: true, score: h(storageKey)[0]! % 30, flags: [], modelVersion: 'mock-0', quality: 'ok' as const };
  }
}

export class InMemoryStorageAdapter implements StorageAdapter {
  private readonly files = new Map<string, Buffer>();
  async put({ key, body }: { key: string; body: Buffer; contentType: string }) {
    if (this.files.has(key)) throw new Error('Files are immutable; use a new key');
    this.files.set(key, body);
    return { sha256: createHash('sha256').update(body).digest('hex') };
  }
  async getSignedUrl({ key, method, ttlSeconds = 300 }: { key: string; method: 'GET' | 'PUT'; ttlSeconds?: number }) {
    const exp = Math.floor(Date.now() / 1000) + Math.min(ttlSeconds, 300);
    return `memory://${encodeURIComponent(key)}?method=${method}&exp=${exp}`;
  }
  async delete(key: string) { this.files.delete(key); }
  has(key: string) { return this.files.has(key); }
}

export class MockPdfAdapter implements PdfAdapter {
  async renderReport({ caseId, html }: { caseId: string; html: string }) {
    return { pdfKey: `reports/${caseId}/${randomUUID()}.pdf`, sha256: createHash('sha256').update(html).digest('hex') };
  }
}

export class ManualIssuerLookupAdapter implements IssuerLookupAdapter {
  async issuerLookup() { return { provider: 'manual', isMock: false, status: 'manual_required' as const }; }
}

export class ManualPaymentAdapter implements PaymentAdapter {
  async recordManualPayment() { return { ok: true as const }; }
}
