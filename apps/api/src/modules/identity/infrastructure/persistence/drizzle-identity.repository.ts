import { and, eq } from 'drizzle-orm';
import type { Database } from '../../../../shared/database/database.js';
import {
  ConcurrentModificationError,
  ConflictError,
} from '../../../../shared/errors/application-error.js';
import type { IdentityRepository } from '../../domain/identity.repository.js';
import { sessions, users } from './identity.schema.js';

export const userAlreadyExists = () =>
  new ConflictError('A user with this email already exists', { code: 'USER_ALREADY_EXISTS' });

function isUniqueViolation(error: unknown): boolean {
  for (let current = error; current instanceof Error; current = current.cause) {
    if ((current as { code?: unknown }).code === '23505') return true;
  }
  return false;
}

export function createDrizzleIdentityRepository(db: Database): IdentityRepository {
  return {
    async addUser(user) {
      try {
        await db.insert(users).values(user);
      } catch (error) {
        if (isUniqueViolation(error)) throw userAlreadyExists();
        throw error;
      }
    },

    async saveUser(user) {
      const updated = await db
        .update(users)
        .set({ ...user, version: user.version + 1 })
        .where(and(eq(users.id, user.id), eq(users.version, user.version)))
        .returning({ id: users.id });
      if (updated.length === 0) throw new ConcurrentModificationError('user');
    },

    async findUserByEmail(email) {
      const [row] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      return row ?? null;
    },

    async findUserById(id) {
      const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      return row ?? null;
    },

    async addSession(session) {
      await db.insert(sessions).values(session);
    },

    async findSession(tokenHash) {
      const [row] = await db
        .select()
        .from(sessions)
        .where(eq(sessions.tokenHash, tokenHash))
        .limit(1);
      return row ?? null;
    },

    async touchSession(tokenHash, at) {
      await db.update(sessions).set({ lastUsedAt: at }).where(eq(sessions.tokenHash, tokenHash));
    },

    async deleteSession(tokenHash) {
      await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
    },

    async deleteSessionsOfUser(userId) {
      await db.delete(sessions).where(eq(sessions.userId, userId));
    },
  };
}
