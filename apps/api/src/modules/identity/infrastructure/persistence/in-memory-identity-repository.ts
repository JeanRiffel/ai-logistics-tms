import {
  ConcurrentModificationError,
  ConflictError,
} from '../../../../shared/errors/application-error.js';
import type { IdentityRepository } from '../../domain/identity.repository.js';
import type { Session } from '../../domain/session.js';
import type { UserProps } from '../../domain/user.js';

/**
 * Users and sessions held in memory, behaving like the PostgreSQL adapter: for tests and for the
 * seed's own temporary user, which must leave no account behind.
 */
export class InMemoryIdentityRepository implements IdentityRepository {
  private readonly users = new Map<string, UserProps>();
  readonly sessions = new Map<string, Session>();

  addUser(user: UserProps): Promise<void> {
    if ([...this.users.values()].some((other) => other.email === user.email)) {
      return Promise.reject(
        new ConflictError('A user with this email already exists', {
          code: 'USER_ALREADY_EXISTS',
        }),
      );
    }
    this.users.set(user.id, { ...user });
    return Promise.resolve();
  }

  saveUser(user: UserProps): Promise<void> {
    if (this.users.get(user.id)?.version !== user.version) {
      return Promise.reject(new ConcurrentModificationError('user'));
    }
    this.users.set(user.id, { ...user, version: user.version + 1 });
    return Promise.resolve();
  }

  findUserByEmail(email: string): Promise<UserProps | null> {
    const user = [...this.users.values()].find((other) => other.email === email);
    return Promise.resolve(user ? { ...user } : null);
  }

  findUserById(id: string): Promise<UserProps | null> {
    const user = this.users.get(id);
    return Promise.resolve(user ? { ...user } : null);
  }

  addSession(session: Session): Promise<void> {
    this.sessions.set(session.tokenHash, { ...session });
    return Promise.resolve();
  }

  findSession(tokenHash: string): Promise<Session | null> {
    const session = this.sessions.get(tokenHash);
    return Promise.resolve(session ? { ...session } : null);
  }

  touchSession(tokenHash: string, at: Date): Promise<void> {
    const session = this.sessions.get(tokenHash);
    if (session) session.lastUsedAt = at;
    return Promise.resolve();
  }

  deleteSession(tokenHash: string): Promise<void> {
    this.sessions.delete(tokenHash);
    return Promise.resolve();
  }

  deleteSessionsOfUser(userId: string): Promise<void> {
    for (const [hash, session] of this.sessions) {
      if (session.userId === userId) this.sessions.delete(hash);
    }
    return Promise.resolve();
  }
}
