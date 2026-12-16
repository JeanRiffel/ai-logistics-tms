import { createApiClient } from '@tms/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signInAction, signOutAction } from './actions';

const session = vi.hoisted(() => ({ saveSession: vi.fn(), deleteSession: vi.fn() }));
const api = vi.hoisted(() => ({ fetch: vi.fn<typeof globalThis.fetch>() }));

vi.mock('@/lib/auth/session', () => session);
vi.mock('@/lib/api/server', () => ({
  getApiClient: () => createApiClient({ baseUrl: 'http://api.test', fetch: api.fetch }),
}));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

const answer = (status: number, body: unknown, headers?: Record<string, string>) =>
  api.fetch.mockResolvedValue(new Response(JSON.stringify(body), { status, headers }));

const signInWith = (email: string, password: string) => {
  const formData = new FormData();
  formData.set('email', email);
  formData.set('password', password);
  return signInAction({ status: 'idle', fieldErrors: {}, values: {} }, formData);
};

const signedIn = {
  token: 'a-session-token',
  expiresAt: '2026-12-17T12:00:00.000Z',
  user: {
    id: '6f9619ff-8b86-4d01-b42d-00cf4fc964ff',
    email: 'ana@example.com',
    name: 'Ana',
    role: 'operator',
  },
};

describe('signInAction', () => {
  it('keeps the token in the session cookie and opens the dashboard', async () => {
    answer(201, signedIn);

    await expect(signInWith('ana@example.com', 'secret-password')).rejects.toThrow('redirect:/');

    expect(session.saveSession).toHaveBeenCalledWith(
      'a-session-token',
      new Date(signedIn.expiresAt),
    );
  });

  it('shows refused credentials on the form, without the password', async () => {
    answer(401, { error: { code: 'INVALID_CREDENTIALS', message: 'Wrong email or password' } });

    await expect(signInWith('ana@example.com', 'wrong-password')).resolves.toMatchObject({
      status: 'error',
      message: 'Wrong email or password.',
      values: { email: 'ana@example.com' },
    });
    expect(session.saveSession).not.toHaveBeenCalled();
  });

  it('asks for both fields without calling the API', async () => {
    await expect(signInWith('', '')).resolves.toMatchObject({
      fieldErrors: { email: 'This field is required.', password: 'This field is required.' },
    });
    expect(api.fetch).not.toHaveBeenCalled();
  });

  it('says when to try again after too many attempts', async () => {
    answer(429, { error: { code: 'RATE_LIMITED', message: 'slow down' } }, { 'retry-after': '30' });

    await expect(signInWith('ana@example.com', 'secret-password')).resolves.toMatchObject({
      message: 'Try again in 30 seconds.',
    });
  });
});

describe('signOutAction', () => {
  it('ends the session in the API and removes the cookie', async () => {
    answer(200, {});

    await expect(signOutAction()).rejects.toThrow('redirect:/sign-in');

    expect(api.fetch.mock.calls[0]?.[0]).toBe('http://api.test/api/v1/auth/sessions/end');
    expect(session.deleteSession).toHaveBeenCalled();
  });

  it('removes the cookie even when the API cannot be reached', async () => {
    api.fetch.mockRejectedValue(new TypeError('fetch failed'));

    await expect(signOutAction()).rejects.toThrow('redirect:/sign-in');

    expect(session.deleteSession).toHaveBeenCalled();
  });
});
