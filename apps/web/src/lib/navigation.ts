import { hasPermission, type Permission, type Role } from '@validate/shared';
import type { DictKey } from './i18n';

export interface NavItem { key: DictKey; href: string; icon: string; anyOf?: Permission[]; hideFor?: Role[] }

/** Shown when the role holds ANY of the listed permissions. The API enforces access regardless. */
export const NAV: NavItem[] = [
  { key: 'dashboard', href: '/dashboard', icon: 'home', hideFor: ['ACCOUNTANT', 'POLICE'] },
  { key: 'kyc', href: '/kyc', icon: 'users', anyOf: ['kyc:read'] },
  { key: 'police', href: '/police', icon: 'file-check', anyOf: ['police:review'] },
  { key: 'cases', href: '/cases', icon: 'file-check', anyOf: ['ops:queue'] },
  { key: 'issuers', href: '/issuer-queue', icon: 'send', anyOf: ['ops:issuer_request'] },
  { key: 'batch', href: '/batches', icon: 'upload', anyOf: ['batch:create', 'batch:read'] },
  { key: 'employees', href: '/employees', icon: 'users', anyOf: ['batch:read'] },
  { key: 'reports', href: '/reports', icon: 'bar', anyOf: ['report:read'] },
  { key: 'qr', href: '/qr-verification', icon: 'qr', anyOf: ['report:read', 'ops:queue', 'admin:settings'] },
  { key: 'audit', href: '/audit-logs', icon: 'scroll', anyOf: ['audit:read'] },
  { key: 'billing', href: '/billing', icon: 'wallet', anyOf: ['invoice:read', 'admin:pricing'] },
  { key: 'organization', href: '/organization', icon: 'building', anyOf: ['user:manage', 'admin:organizations'] },
  { key: 'settings', href: '/settings', icon: 'settings', anyOf: ['admin:settings'] },
];

export const navForRole = (role: Role) => NAV.filter((n) => !n.hideFor?.includes(role) && (!n.anyOf || n.anyOf.some((p) => hasPermission(role, p))));
