import { describe, expect, it } from 'vitest';
import { navForRole } from '../navigation';

const keys = (r: Parameters<typeof navForRole>[0]) => navForRole(r).map((n) => n.key);

describe('role-based navigation (build plan roles)', () => {
  it('employees have no portal beyond the landing page', () => expect(keys('EMPLOYEE')).toEqual(['dashboard']));
  it('auditors are read-only: no user management or settings', () => {
    const k = keys('AUDITOR');
    expect(k).toEqual(expect.arrayContaining(['audit', 'reports', 'batch']));
    expect(k).not.toContain('organization');
    expect(k).not.toContain('settings');
  });
  it('HR operators cannot manage users or billing', () => {
    expect(keys('HR_OPERATOR')).not.toContain('organization');
    expect(keys('HR_OPERATOR')).not.toContain('billing');
  });
  it('analysts get the case queue and issuer queue, not pricing or settings', () => {
    expect(keys('ANALYST')).toEqual(expect.arrayContaining(['cases', 'issuers']));
    expect(keys('ANALYST')).not.toContain('settings');
    expect(keys('ANALYST')).not.toContain('batch');
  });
  it('Relyn admin manages tenants, pricing and settings', () => {
    expect(keys('RELYN_ADMIN')).toEqual(expect.arrayContaining(['organization', 'billing', 'settings']));
  });
});
