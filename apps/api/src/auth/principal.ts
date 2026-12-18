import { MFA_REQUIRED_ROLES, ORGLESS_ROLES, ROLES, type Role } from '@validate/shared';

export interface Principal {
  authUserId: string;
  userId?: string; // filled after DB lookup
  role: Role;
  orgId: string | null; // null for Relyn staff (ANALYST, RELYN_ADMIN)
  mfa: boolean;
}

export class PrincipalError extends Error {}

/** Pure function: verified JWT claims → Principal. Unit-tested. */
export function principalFromClaims(claims: Record<string, unknown>, opts: { requireMfa?: boolean } = {}): Principal {
  const requireMfa = opts.requireMfa ?? true;
  const sub = claims.sub;
  if (typeof sub !== 'string' || !sub) throw new PrincipalError('Missing subject');

  const realmRoles = ((claims.realm_access as { roles?: unknown } | undefined)?.roles ?? []) as unknown[];
  const roles = realmRoles.filter((r): r is Role => typeof r === 'string' && (ROLES as readonly string[]).includes(r));
  if (roles.length !== 1) throw new PrincipalError('User must hold exactly one Validate role');
  const role = roles[0]!;
  if (role === 'EMPLOYEE') throw new PrincipalError('Employees use consent links, not accounts');

  const org = typeof claims.org_id === 'string' && claims.org_id ? claims.org_id : null;
  const relyn = ORGLESS_ROLES.includes(role);
  if (!relyn && !org) throw new PrincipalError('Customer user without organization');
  if (relyn && org) throw new PrincipalError('Relyn staff must not be bound to an organization');

  const amr = Array.isArray(claims.amr) ? (claims.amr as unknown[]) : [];
  const mfa = amr.includes('otp') || amr.includes('mfa');
  if (requireMfa && MFA_REQUIRED_ROLES.includes(role) && !mfa) throw new PrincipalError('Two-factor authentication required');

  return { authUserId: sub, role, orgId: org, mfa };
}
