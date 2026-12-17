import { describe, it } from 'vitest';
import { expectPermission, type Operations } from '../../../testing/expect-permission.js';
import { createInMemoryIdentityRepository, createUserAdmin } from '../index.js';

describe('user administration authorization', () => {
  const users = createUserAdmin({
    db: {} as never,
    repository: createInMemoryIdentityRepository(),
  });

  it.each([
    [
      'createUser',
      'users:manage',
      (c) =>
        users.createUser(c, {
          email: 'a@b.co',
          name: 'A',
          role: 'viewer',
          password: 'long enough password',
        }),
    ],
    ['setPassword', 'users:manage', (c) => users.setPassword(c, 'x@b.co', 'long enough password')],
    ['deactivateUser', 'users:manage', (c) => users.deactivateUser(c, 'x@b.co')],
  ] satisfies Operations)('%s takes %s', (_name, permission, operation) =>
    expectPermission(permission, operation),
  );
});
