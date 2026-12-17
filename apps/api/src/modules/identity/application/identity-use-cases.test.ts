import { beforeEach, describe, expect, it } from 'vitest';
import { ABSOLUTE_LIMIT_MS, IDLE_LIMIT_MS } from '../domain/session.js';
import { scryptPasswords, sessionTokens } from '../infrastructure/credentials.js';
import { InMemoryIdentityRepository } from '../infrastructure/persistence/in-memory-identity-repository.js';
import {
  makeAuthenticate,
  makeCreateUser,
  makeDeactivateUser,
  makeSetPassword,
  makeSignIn,
  makeSignOut,
  type IdentityDeps,
} from './identity-use-cases.js';
import { CALLER } from '../../../testing/callers.js';

const T0 = new Date('2026-12-16T12:00:00.000Z');
const PASSWORD = 'correct horse battery';
const HOUR = 60 * 60 * 1000;

describe('identity use cases', () => {
  let now: Date;
  let repository: InMemoryIdentityRepository;
  let deps: IdentityDeps;

  beforeEach(async () => {
    now = T0;
    repository = new InMemoryIdentityRepository();
    let n = 0;
    deps = {
      identity: repository,
      passwords: scryptPasswords,
      tokens: sessionTokens,
      newId: () => `6f1c1d4e-0000-4000-8000-${String(++n).padStart(12, '0')}`,
      now: () => now,
    };
    await makeCreateUser(deps)(CALLER, {
      email: ' Ana@Example.com ',
      name: 'Ana',
      role: 'operator',
      password: PASSWORD,
    });
  });

  const signIn = (email = 'ana@example.com', password = PASSWORD) =>
    makeSignIn(deps)({ email, password });
  const authenticate = (token: string) => makeAuthenticate(deps)(token);
  const later = (ms: number) => (now = new Date(now.getTime() + ms));

  it('signs in whatever the case of the email, and knows the caller', async () => {
    const { token, user, expiresAt } = await signIn('ANA@example.COM');

    expect(user.email).toBe('ana@example.com');
    expect(expiresAt).toEqual(new Date(T0.getTime() + ABSOLUTE_LIMIT_MS));
    const caller = await authenticate(token);
    expect(caller).toMatchObject({ callerId: user.id, name: 'Ana', kind: 'user' });
    expect(caller?.permissions).toContain('orders:write');
    expect(caller?.permissions).not.toContain('carriers:write');
  });

  it('stores neither the password nor the token', async () => {
    const { token } = await signIn();

    const stored = JSON.stringify([
      await repository.findUserByEmail('ana@example.com'),
      [...repository.sessions.values()],
    ]);
    expect(stored).not.toContain(PASSWORD);
    expect(stored).not.toContain(token);
  });

  it.each([
    ['a wrong password', 'ana@example.com', 'wrong password!'],
    ['an unknown email', 'bruno@example.com', PASSWORD],
  ])('refuses %s with the same error', async (_label, email, password) => {
    await expect(signIn(email, password)).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      message: 'Wrong email or password',
    });
  });

  it('ends a session after 8 hours without use, and extends it while used', async () => {
    const { token } = await signIn();
    later(IDLE_LIMIT_MS - 1);
    expect(await authenticate(token)).not.toBeNull();
    later(IDLE_LIMIT_MS - 1);
    expect(await authenticate(token)).not.toBeNull();

    later(IDLE_LIMIT_MS);
    expect(await authenticate(token)).toBeNull();
    expect(repository.sessions.size).toBe(0);
  });

  it('ends a session after 24 hours however much it is used', async () => {
    const { token } = await signIn();
    for (let hour = 4; hour < 24; hour += 4) {
      later(4 * HOUR);
      expect(await authenticate(token)).not.toBeNull();
    }

    later(4 * HOUR);
    expect(await authenticate(token)).toBeNull();
  });

  it('ends only that session on sign-out', async () => {
    const first = await signIn();
    const second = await signIn();

    await makeSignOut(deps)(first.token);

    expect(await authenticate(first.token)).toBeNull();
    expect(await authenticate(second.token)).not.toBeNull();
  });

  it('ends every session on deactivation, and refuses further sign-ins', async () => {
    const { token } = await signIn();

    await makeDeactivateUser(deps)(CALLER, 'ana@example.com');

    expect(await authenticate(token)).toBeNull();
    await expect(signIn()).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('ends every session when the password changes', async () => {
    const { token } = await signIn();

    await makeSetPassword(deps)(CALLER, 'ana@example.com', 'another long password');

    expect(await authenticate(token)).toBeNull();
    await expect(signIn()).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    await expect(signIn('ana@example.com', 'another long password')).resolves.toBeTruthy();
  });

  it('refuses a duplicate email, a short password and an unknown user', async () => {
    const create = makeCreateUser(deps);
    const ana = { email: 'ana@example.com', name: 'Ana', role: 'viewer', password: PASSWORD };

    await expect(create(CALLER, ana as never)).rejects.toMatchObject({
      code: 'USER_ALREADY_EXISTS',
    });
    await expect(
      create(CALLER, { ...ana, email: 'b@x.com', password: 'short' } as never),
    ).rejects.toThrow(/12 to 200/);
    await expect(makeDeactivateUser(deps)(CALLER, 'nobody@example.com')).rejects.toMatchObject({
      kind: 'not_found',
    });
  });
});
