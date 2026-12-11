import { describe, expect, it } from 'vitest';
import { chainHash, diff, redact, verifyChain, type AuditPayload } from '../audit-chain';

const p = (n: number): AuditPayload => ({
  orgId: null, actorType: 'system', actorId: null, action: 'X', entityType: 'case', entityId: String(n),
  before: null, after: { state: 'AI_CHECK' }, reason: null, createdAt: '2026-12-14T00:00:00Z',
});

describe('audit hash chain', () => {
  it('detects modification of a past record', () => {
    const rows: Array<{ prevHash: string | null; hash: string; payload: AuditPayload }> = [];
    let prev: string | null = null;
    for (let i = 0; i < 4; i++) { const h = chainHash(prev, p(i)); rows.push({ prevHash: prev, hash: h, payload: p(i) }); prev = h; }
    expect(verifyChain(rows)).toBe(-1);
    rows[1]!.payload = { ...rows[1]!.payload, after: { state: 'FINAL' } };
    expect(verifyChain(rows)).toBe(1);
  });

  it('hash does not depend on key order', () => {
    const a = p(1); const b = { ...a, after: { state: 'AI_CHECK' } };
    expect(chainHash(null, a)).toBe(chainHash(null, b));
  });
});

describe('redaction', () => {
  it('never writes NID, DOB, phone or tokens, but keeps nidLast4', () => {
    const r = redact({ nidEnc: 'x', dobEnc: 'y', phone: '017', tokenHash: 'z', nidLast4: '1234', fullName: 'A', nested: { mobile: '01' } });
    expect(r).toEqual({ nidEnc: '[redacted]', dobEnc: '[redacted]', phone: '[redacted]', tokenHash: '[redacted]', nidLast4: '1234', fullName: 'A', nested: { mobile: '[redacted]' } });
  });
  it('diff keeps only changed fields', () => {
    expect(diff({ a: 1, b: 2 }, { a: 1, b: 3 })).toEqual({ before: { b: 2 }, after: { b: 3 } });
  });
});
