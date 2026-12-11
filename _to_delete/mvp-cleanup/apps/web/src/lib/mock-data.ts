// DEMO DATA — fictional organizations and case numbers for UI development only.
// Replaced by GET /v1/dashboard/summary in Sprint 2.
export const kpis = {
  total: { value: 12480, delta: 12.5 },
  verified: { value: 11267, delta: 14.2 },
  flagged: { value: 742, delta: 8.1 },
  pending: { value: 471, delta: -6.3 },
};
// Final outcomes (build plan): verified, not_genuine, unable_to_verify (+ consent_refused / withdrawn)
export const breakdown = [
  { key: 'verified', value: 11267, color: '#10b981' },
  { key: 'notGenuine', value: 742, color: '#ef4444' },
  { key: 'unable', value: 471, color: '#cbd5e1' },
] as const;
export const trend = [
  { d: 'Dec 04', total: 5600, verified: 4900 },
  { d: 'Dec 05', total: 7300, verified: 6100 },
  { d: 'Dec 06', total: 8200, verified: 7200 },
  { d: 'Dec 07', total: 10100, verified: 8600 },
  { d: 'Dec 08', total: 11000, verified: 9500 },
  { d: 'Dec 09', total: 11800, verified: 10200 },
  { d: 'Dec 10', total: 12480, verified: 11267 },
];
export const sparks = {
  total: [4, 6, 5, 7, 6, 8, 7, 9, 8, 10],
  verified: [3, 5, 4, 6, 5, 7, 6, 8, 7, 9],
  flagged: [2, 4, 3, 5, 4, 6, 5, 6, 7, 8],
  pending: [3, 4, 3, 5, 6, 5, 7, 6, 8, 9],
};
export const activities = [
  { kind: 'verified', title: 'Certificate Verified', sub: 'Case #VC-2026-1210-7842', ago: '2 min ago' },
  { kind: 'batch', title: 'New Batch Uploaded', sub: '124 employees', ago: '5 min ago' },
  { kind: 'flagged', title: 'Flagged Document', sub: 'Case #VC-2026-1210-7841', ago: '8 min ago' },
  { kind: 'report', title: 'Report Generated', sub: 'Case #VC-2026-1210-7840', ago: '12 min ago' },
  { kind: 'approved', title: 'Verification Approved', sub: 'Case #VC-2026-1210-7839', ago: '15 min ago' },
] as const;
export const topOrgs = [
  { name: 'Padma Demo Bank', cases: 3120, delta: 12, color: '#2563eb' },
  { name: 'Meghna Trust Bank', cases: 2850, delta: 10, color: '#dc2626' },
  { name: 'Jamuna Finance Ltd', cases: 2421, delta: 8, color: '#16a34a' },
  { name: 'Karnaphuli Capital', cases: 1980, delta: 7, color: '#0d9488' },
];
