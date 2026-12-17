import type { Permission } from '../../../shared/application/authorization.js';

export const ROLES = ['viewer', 'operator', 'admin'] as const;
export type Role = (typeof ROLES)[number];

const READ = [
  'carriers:read',
  'orders:read',
  'freight:read',
  'shipments:read',
  'tracking:read',
  'occurrences:read',
] as const;
const OPERATE = ['orders:write', 'freight:write', 'shipments:write', 'occurrences:write'] as const;
const ADMINISTER = ['carriers:write', 'users:manage'] as const;

/** Roles are fixed sets of permissions (ADR-009). */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  viewer: READ,
  operator: [...READ, ...OPERATE],
  admin: [...READ, ...OPERATE, ...ADMINISTER],
};
