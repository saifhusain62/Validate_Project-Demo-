import { principalFromClaims } from './principal';
import { orgFilter, scopeOf } from './tenant';

const base = { sub: 'auth-1', amr: ['pwd', 'otp'] };

describe('principalFromClaims', () => {
  it('accepts a customer user with 2FA and an org', () => {
    expect(principalFromClaims({ ...base, realm_access: { roles: ['HR_OPERATOR', 'offline_access'] }, org_id: 'o1' }).role).toBe('HR_OPERATOR');
  });
  it('rejects any account without 2FA', () => {
    for (const role of ['ORG_ADMIN', 'HR_OPERATOR', 'AUDITOR', 'ANALYST', 'RELYN_ADMIN']) {
      expect(() => principalFromClaims({ sub: 'x', amr: ['pwd'], realm_access: { roles: [role] }, org_id: ['ANALYST', 'RELYN_ADMIN'].includes(role) ? undefined : 'o1' })).toThrow(/Two-factor/);
    }
  });
  it('allows sign-in without 2FA only when it is turned off (local development)', () => {
    const p = principalFromClaims({ sub: 'x', amr: ['pwd'], realm_access: { roles: ['RELYN_ADMIN'] } }, { requireMfa: false });
    expect(p.role).toBe('RELYN_ADMIN');
    expect(p.mfa).toBe(false);
  });
  it('customer users need an org; Relyn staff must not have one', () => {
    expect(() => principalFromClaims({ ...base, realm_access: { roles: ['ORG_ADMIN'] } })).toThrow();
    expect(() => principalFromClaims({ ...base, realm_access: { roles: ['ANALYST'] }, org_id: 'o1' })).toThrow();
    expect(principalFromClaims({ ...base, realm_access: { roles: ['ANALYST'] } }).orgId).toBeNull();
  });
  it('rejects multiple roles and employee accounts', () => {
    expect(() => principalFromClaims({ ...base, realm_access: { roles: ['AUDITOR', 'ANALYST'] }, org_id: 'o1' })).toThrow();
    expect(() => principalFromClaims({ ...base, realm_access: { roles: ['EMPLOYEE'] }, org_id: 'o1' })).toThrow(/consent links/);
  });
});

describe('scope (tenant guard)', () => {
  it('customer users are always pinned to their own org', () => {
    const s = scopeOf({ authUserId: 'a', role: 'AUDITOR', orgId: 'org-A', mfa: true });
    expect(orgFilter(s)).toEqual({ orgId: 'org-A' });
  });
  it('Relyn staff get the cross-tenant scope', () => {
    expect(scopeOf({ authUserId: 'a', role: 'ANALYST', orgId: null, mfa: true }).kind).toBe('relyn');
  });
});
