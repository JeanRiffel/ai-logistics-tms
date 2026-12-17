import { ForbiddenError } from '../errors/application-error.js';
import type { CallerContext } from './caller-context.js';

/** Every permission the application knows, one per operation kind (ADR-009). */
export const PERMISSIONS = [
  'carriers:read',
  'carriers:write',
  'orders:read',
  'orders:write',
  'freight:read',
  'freight:write',
  'shipments:read',
  'shipments:write',
  'tracking:read',
  /** Record what a carrier reported. No user role has it. */
  'tracking:write',
  'occurrences:read',
  'occurrences:write',
  'users:manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** Every operation calls this before doing anything else. */
export function requirePermission(caller: CallerContext, permission: Permission): void {
  if (!caller.permissions.includes(permission)) {
    throw new ForbiddenError(`Missing permission '${permission}'`);
  }
}

/** The application acting by itself: scheduled jobs and command-line tools. */
export function systemCaller(name: string, permissions: readonly Permission[]): CallerContext {
  return { callerId: `system:${name}`, kind: 'system', permissions };
}
