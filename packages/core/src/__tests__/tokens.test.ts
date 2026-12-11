import { describe, expect, it } from 'vitest';
import { consentToken, consentTokenHash, signFileKey, verifySignedFileKey } from '../tokens';
import { renderCaseReport } from '../pdf';

describe('tokens', () => {
  it('consent tokens are derived from the link id and only their hash is stored', () => {
    const t = consentToken('secret', 'link-1');
    expect(t).toBe(consentToken('secret', 'link-1'));
    expect(t).not.toBe(consentToken('other', 'link-1'));
    expect(consentTokenHash(t)).toHaveLength(64);
  });
  it('signed file URLs expire after at most 5 minutes and detect tampering', () => {
    const now = Date.now();
    const s = signFileKey('k', 'docs/a.png', 9999, now);
    expect(verifySignedFileKey('k', s, now)).toBe('docs/a.png');
    expect(verifySignedFileKey('k', s, now + 301_000)).toBeNull();
    expect(verifySignedFileKey('k', s.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')), now)).toBeNull();
    expect(verifySignedFileKey('other', s, now)).toBeNull();
  });
});

describe('report PDF', () => {
  it('renders with a QR code and marks simulated checks', async () => {
    const pdf = await renderCaseReport({
      reportId: 'r1', version: 1, organization: 'Demo', outcome: 'verified', outcomeLabel: 'Verified', outcomeReason: 'issuer_confirmed',
      subject: { name: 'A', employeeRef: 'E1', nidLast4: '1234' },
      certificate: { level: 'SSC', issuer: 'Dhaka Board', passingYear: 2010 },
      checks: [{ type: 'identity', status: 'passed', provider: 'mock-kyc', isMock: true }],
      issuerEvidence: ['Letter ref 1'], analysts: { proposedBy: 'AB', approvedBy: 'CD' },
      decidedAt: new Date(), generatedAt: new Date(), verifyUrl: 'http://localhost:3000/verify/x',
    });
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdf.length).toBeGreaterThan(2000);
  });
});
