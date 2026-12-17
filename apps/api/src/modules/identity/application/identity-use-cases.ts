import { requirePermission } from '../../../shared/application/authorization.js';
import type { CallerContext } from '../../../shared/application/caller-context.js';
import { NotFoundError, UnauthorizedError } from '../../../shared/errors/application-error.js';
import type { IdentityRepository } from '../domain/identity.repository.js';
import { ROLE_PERMISSIONS, type Role } from '../domain/permissions.js';
import { ABSOLUTE_LIMIT_MS, isLive } from '../domain/session.js';
import { assertPassword, newUser, normalizeEmail, type UserProps } from '../domain/user.js';

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, stored: string): Promise<boolean>;
}

export interface SessionTokens {
  generate(): string;
  hash(token: string): string;
}

export interface IdentityDeps {
  identity: IdentityRepository;
  passwords: PasswordHasher;
  tokens: SessionTokens;
  newId: () => string;
  now: () => Date;
}

/** How stale `lastUsedAt` may get before it is written again. */
const TOUCH_AFTER_MS = 60 * 1000;

const badCredentials = () =>
  new UnauthorizedError('Wrong email or password', { code: 'INVALID_CREDENTIALS' });

export function makeSignIn({ identity, passwords, tokens, now }: IdentityDeps) {
  // Verified when there is no such user, so both answers take as long.
  let decoy: Promise<string> | undefined;
  return async ({ email, password }: { email: string; password: string }) => {
    const user = await identity.findUserByEmail(normalizeEmail(email));
    const stored = user?.passwordHash ?? (await (decoy ??= passwords.hash(tokens.generate())));
    const matches = await passwords.verify(password, stored);
    if (!user || !matches || !user.active) throw badCredentials();

    const token = tokens.generate();
    const at = now();
    const expiresAt = new Date(at.getTime() + ABSOLUTE_LIMIT_MS);
    await identity.addSession({
      tokenHash: tokens.hash(token),
      userId: user.id,
      createdAt: at,
      lastUsedAt: at,
      expiresAt,
    });
    return { token, expiresAt, user };
  };
}

/** The caller a token stands for, or `null` when it no longer does. */
export function makeAuthenticate({ identity, tokens, now }: IdentityDeps) {
  return async (token: string): Promise<CallerContext | null> => {
    const tokenHash = tokens.hash(token);
    const session = await identity.findSession(tokenHash);
    if (!session) return null;
    const at = now();
    const user = isLive(session, at) ? await identity.findUserById(session.userId) : null;
    if (!user?.active) {
      await identity.deleteSession(tokenHash);
      return null;
    }
    if (at.getTime() - session.lastUsedAt.getTime() >= TOUCH_AFTER_MS) {
      await identity.touchSession(tokenHash, at);
    }
    return {
      callerId: user.id,
      name: user.name,
      kind: 'user',
      permissions: ROLE_PERMISSIONS[user.role],
    };
  };
}

export function makeSignOut({ identity, tokens }: IdentityDeps) {
  return (token: string): Promise<void> => identity.deleteSession(tokens.hash(token));
}

export function makeCreateUser({ identity, passwords, newId, now }: IdentityDeps) {
  return async (
    caller: CallerContext,
    input: { email: string; name: string; role: Role; password: string },
  ): Promise<UserProps> => {
    requirePermission(caller, 'users:manage');
    assertPassword(input.password);
    const user = newUser({
      ...input,
      id: newId(),
      passwordHash: await passwords.hash(input.password),
      now: now(),
    });
    await identity.addUser(user);
    return user;
  };
}

async function requireUser(identity: IdentityRepository, email: string): Promise<UserProps> {
  const user = await identity.findUserByEmail(normalizeEmail(email));
  if (!user) throw new NotFoundError('User', normalizeEmail(email));
  return user;
}

/** Sets a new password and ends the user's sessions. */
export function makeSetPassword({ identity, passwords, now }: IdentityDeps) {
  return async (caller: CallerContext, email: string, password: string): Promise<void> => {
    requirePermission(caller, 'users:manage');
    assertPassword(password);
    const user = await requireUser(identity, email);
    const passwordHash = await passwords.hash(password);
    await identity.saveUser({ ...user, passwordHash, updatedAt: now() });
    await identity.deleteSessionsOfUser(user.id);
  };
}

export function makeDeactivateUser({ identity, now }: IdentityDeps) {
  return async (caller: CallerContext, email: string): Promise<void> => {
    requirePermission(caller, 'users:manage');
    const user = await requireUser(identity, email);
    await identity.saveUser({ ...user, active: false, updatedAt: now() });
    await identity.deleteSessionsOfUser(user.id);
  };
}
