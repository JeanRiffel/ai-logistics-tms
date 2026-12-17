import { PERMISSIONS, type Permission } from '../shared/application/authorization.js';
import type { CallerContext } from '../shared/application/caller-context.js';

/** A caller holding exactly these permissions. */
export function callerWith(...permissions: Permission[]): CallerContext {
  return { callerId: 'test-caller', name: 'Tester', kind: 'user', permissions };
}

/** For tests that are not about authorization. */
export const CALLER = callerWith(...PERMISSIONS);
