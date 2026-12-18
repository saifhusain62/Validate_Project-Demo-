/**
 * Six roles, as defined in the MVP build plan ("Users and roles").
 * Customer side: ORG_ADMIN, HR_OPERATOR, AUDITOR, EMPLOYEE (token link, no account).
 * Relyn side:    ANALYST, RELYN_ADMIN.
 */
export const ROLES = ['ORG_ADMIN', 'HR_OPERATOR', 'AUDITOR', 'EMPLOYEE', 'ANALYST', 'RELYN_ADMIN', 'ACCOUNTANT', 'POLICE'] as const;
export type Role = (typeof ROLES)[number];

/** Roles that work at Relyn and have no organization (org_id is null). */
export const RELYN_ROLES: readonly Role[] = ['ANALYST', 'RELYN_ADMIN'];
/** Roles without an organization: Relyn staff and the police verifiers (who see only what banks send them). */
export const ORGLESS_ROLES: readonly Role[] = [...RELYN_ROLES, 'POLICE'];
/** Every account holder needs two-factor sign-in. Employees use one-time links instead of accounts. */
export const MFA_REQUIRED_ROLES: readonly Role[] = ROLES.filter((r) => r !== 'EMPLOYEE');

export const PERMISSIONS = [
  // customer portal
  'user:manage', 'batch:create', 'batch:read', 'batch:read_all', 'subject:read',
  'report:read', 'export:results', 'audit:read', 'audit:export', 'invoice:read',
  // Relyn operations
  'ops:queue', 'ops:issuer_request', 'ops:evidence', 'ops:propose', 'ops:approve', 'document:view',
  // Relyn admin
  'admin:organizations', 'admin:pricing', 'admin:issuers', 'admin:analysts', 'admin:settings', 'admin:health',
  // new-customer KYC (bank accountant) and police verification
  'kyc:create', 'kyc:read', 'kyc:send_police', 'police:review',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Single source of truth for RBAC — used by API guards and web navigation. */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  ORG_ADMIN: ['user:manage', 'batch:read', 'batch:read_all', 'subject:read', 'report:read', 'export:results', 'audit:read', 'audit:export', 'invoice:read'],
  HR_OPERATOR: ['batch:create', 'batch:read', 'subject:read', 'report:read'],
  AUDITOR: ['batch:read', 'batch:read_all', 'subject:read', 'report:read', 'export:results', 'audit:read', 'audit:export'],
  EMPLOYEE: [], // acts only through its signed consent token
  ANALYST: ['ops:queue', 'ops:issuer_request', 'ops:evidence', 'ops:propose', 'ops:approve', 'document:view', 'subject:read'],
  RELYN_ADMIN: ['admin:organizations', 'admin:pricing', 'admin:issuers', 'admin:analysts', 'admin:settings', 'admin:health', 'audit:read'],
  ACCOUNTANT: ['kyc:create', 'kyc:read', 'kyc:send_police'],
  POLICE: ['police:review'],
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
