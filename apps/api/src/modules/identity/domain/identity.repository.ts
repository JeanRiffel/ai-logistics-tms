import type { Session } from './session.js';
import type { UserProps } from './user.js';

export interface IdentityRepository {
  /** Rejects with `ConflictError` (`USER_ALREADY_EXISTS`) when the email is taken. */
  addUser(user: UserProps): Promise<void>;
  /** Rejects with `ConcurrentModificationError` when the user changed since it was read. */
  saveUser(user: UserProps): Promise<void>;
  findUserByEmail(email: string): Promise<UserProps | null>;
  findUserById(id: string): Promise<UserProps | null>;

  addSession(session: Session): Promise<void>;
  findSession(tokenHash: string): Promise<Session | null>;
  touchSession(tokenHash: string, at: Date): Promise<void>;
  deleteSession(tokenHash: string): Promise<void>;
  deleteSessionsOfUser(userId: string): Promise<void>;
}
