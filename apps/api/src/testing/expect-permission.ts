import { expect } from 'vitest';
import { PERMISSIONS, type Permission } from '../shared/application/authorization.js';
import type { CallerContext } from '../shared/application/caller-context.js';
import { ForbiddenError } from '../shared/errors/application-error.js';
import { callerWith } from './callers.js';

/** A row of a permission table: name, permission and how to run the operation. */
export type Operations = [string, Permission, (caller: CallerContext) => Promise<unknown>][];

/**
 * Denied: every permission but the needed one is not enough. Allowed: the needed one alone gets past
 * the check (the operation may then fail for another reason, such as an unknown id).
 */
export async function expectPermission(
  needed: Permission,
  operation: (caller: CallerContext) => Promise<unknown>,
): Promise<void> {
  const others = callerWith(...PERMISSIONS.filter((permission) => permission !== needed));
  await expect(operation(others)).rejects.toBeInstanceOf(ForbiddenError);

  const refusal: unknown = await operation(callerWith(needed)).then(
    () => null,
    (error: unknown) => error,
  );
  expect(refusal).not.toBeInstanceOf(ForbiddenError);
}
