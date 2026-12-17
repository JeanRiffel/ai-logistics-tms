import { ApiErrorResponseSchema, SignInResponseSchema } from '@tms/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppInstance } from '../../../shared/http/types.js';
import { buildTestApp } from '../../../testing/build-test-app.js';
import { createUserAdmin, createIdentityApi } from '../index.js';
import { InMemoryIdentityRepository } from '../infrastructure/persistence/in-memory-identity-repository.js';
import { SIGN_IN_LIMIT } from './auth.routes.js';
import { CALLER } from '../../../testing/callers.js';

const PASSWORD = 'correct horse battery';
const credentials = { email: 'ana@example.com', password: PASSWORD };

describe('authentication HTTP API', () => {
  let app: AppInstance;
  let repository: InMemoryIdentityRepository;

  beforeEach(async () => {
    repository = new InMemoryIdentityRepository();
    await createUserAdmin({ db: {} as never, repository }).createUser(CALLER, {
      email: credentials.email,
      name: 'Ana',
      role: 'admin',
      password: PASSWORD,
    });
    app = await buildTestApp(undefined, {}, { identity: repository });
  });

  afterEach(async () => {
    await app.close();
  });

  const signIn = (payload: object = credentials) =>
    app.inject({ method: 'POST', url: '/api/v1/auth/sessions', payload });
  const signOut = (authorization?: string) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/sessions/end',
      headers: authorization ? { authorization } : {},
      payload: {},
    });
  const caller = (token: string) =>
    createIdentityApi({ db: {} as never, repository }).authenticate(token);

  it('signs in with 201, a token and the user, without caching or leaking the hash', async () => {
    const response = await signIn();

    expect(response.statusCode).toBe(201);
    expect(response.headers['cache-control']).toBe('no-store');
    const body = SignInResponseSchema.parse(response.json());
    expect(body.user).toMatchObject({ email: 'ana@example.com', role: 'admin' });
    expect(response.body).not.toContain('scrypt');
    expect(await caller(body.token)).toMatchObject({ callerId: body.user.id });
  });

  it('signs out, and refuses the ended session', async () => {
    const { token } = (await signIn()).json<{ token: string }>();

    expect((await signOut(`Bearer ${token}`)).statusCode).toBe(200);
    expect(await caller(token)).toBeNull();
    expect((await signOut(`Bearer ${token}`)).statusCode).toBe(401);
  });

  it('answers 401 to wrong credentials and to a sign-out without a token', async () => {
    const wrong = await signIn({ ...credentials, password: 'not the password' });

    expect(wrong.statusCode).toBe(401);
    expect(ApiErrorResponseSchema.parse(wrong.json()).error.code).toBe('INVALID_CREDENTIALS');
    expect((await signOut()).statusCode).toBe(401);
    expect((await signOut('Basic abc')).statusCode).toBe(401);
  });

  it('answers 400 to an incomplete or oversized request', async () => {
    expect((await signIn({ email: 'ana@example.com' })).statusCode).toBe(400);
    expect((await signIn({ ...credentials, password: 'x'.repeat(201) })).statusCode).toBe(400);
  });

  it('limits sign-in attempts far below the general limit', async () => {
    const wrong = { ...credentials, password: 'not the password' };
    for (let i = 0; i < SIGN_IN_LIMIT; i += 1) expect((await signIn(wrong)).statusCode).toBe(401);

    expect((await signIn()).statusCode).toBe(429);
  });
});
