import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  createDatabaseConnection,
  type DatabaseConnection,
} from '../../../../shared/database/database.js';
import { describeWithDatabase, testDatabaseUrl } from '../../../../testing/test-database.js';
import { newUser } from '../../domain/user.js';
import { createDrizzleIdentityRepository } from './drizzle-identity.repository.js';

const ID = '6f1c1d4e-0000-4000-8000-00000000000a';
const T0 = new Date('2026-12-16T10:00:00.123Z');
const user = (id = ID, email = 'ana@example.com') =>
  newUser({ id, email, name: 'Ana', role: 'operator', passwordHash: 'hash', now: T0 });
const session = (tokenHash: string) => ({
  tokenHash,
  userId: ID,
  createdAt: T0,
  lastUsedAt: T0,
  expiresAt: new Date(T0.getTime() + 1000),
});

describeWithDatabase('Drizzle identity repository (PostgreSQL)', () => {
  let connection: DatabaseConnection;
  let repository: ReturnType<typeof createDrizzleIdentityRepository>;

  beforeAll(async () => {
    connection = createDatabaseConnection({ url: testDatabaseUrl as string, poolMax: 2 });
    await migrate(connection.db, {
      migrationsFolder: './drizzle',
      migrationsSchema: 'drizzle',
      migrationsTable: '__drizzle_migrations',
    });
    repository = createDrizzleIdentityRepository(connection.db);
  });

  beforeEach(async () => {
    await connection.db.execute(sql`truncate table identity.users cascade`);
  });

  afterAll(async () => {
    await connection.close();
  });

  it('stores a user, refuses the same email and detects a concurrent change', async () => {
    await repository.addUser(user());
    expect(await repository.findUserByEmail('ana@example.com')).toEqual(user());
    await expect(
      repository.addUser(user('6f1c1d4e-0000-4000-8000-00000000000b')),
    ).rejects.toMatchObject({ code: 'USER_ALREADY_EXISTS' });

    await repository.saveUser({ ...user(), active: false });
    expect((await repository.findUserById(ID))?.version).toBe(2);
    await expect(repository.saveUser(user())).rejects.toMatchObject({
      code: 'CONCURRENT_MODIFICATION',
    });
  });

  it('stores, touches and deletes sessions', async () => {
    await repository.addUser(user());
    await repository.addSession(session('one'));
    await repository.addSession(session('two'));

    const at = new Date(T0.getTime() + 500);
    await repository.touchSession('one', at);
    expect((await repository.findSession('one'))?.lastUsedAt).toEqual(at);

    await repository.deleteSession('one');
    expect(await repository.findSession('one')).toBeNull();
    await repository.deleteSessionsOfUser(ID);
    expect(await repository.findSession('two')).toBeNull();
  });
});
