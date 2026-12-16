import { ApiClientError } from '@tms/api-client';
import { describe, expect, it, vi } from 'vitest';
import { bearerFetch } from '@/lib/api/bearer-fetch';
import { callApi } from '@/lib/api/load';
import { sessionCookieOptions } from './cookie';

vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));

const sentHeaders = async (token: string | undefined) => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response());
  await bearerFetch(() => Promise.resolve(token), fetch)('http://api.test', {
    headers: { accept: 'application/json' },
  });
  return new Headers(fetch.mock.calls[0]?.[1]?.headers);
};

describe('session forwarding', () => {
  it('sends the token as a Bearer header, keeping the others', async () => {
    const headers = await sentHeaders('abc');

    expect(headers.get('authorization')).toBe('Bearer abc');
    expect(headers.get('accept')).toBe('application/json');
  });

  it('sends no credential without a session', async () => {
    expect((await sentHeaders(undefined)).has('authorization')).toBe(false);
  });

  it('keeps the cookie from scripts, and on TLS in production', () => {
    const expires = new Date('2026-12-17T00:00:00Z');

    expect(sessionCookieOptions(expires, true)).toMatchObject({
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      expires,
    });
    expect(sessionCookieOptions(expires, false).secure).toBe(false);
  });

  it('sends the user to sign in when the API refuses the session', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const refused = new ApiClientError('Unauthorized', { status: 401, code: 'UNAUTHORIZED' });

    await expect(callApi('orders.list', () => Promise.reject(refused))).rejects.toThrow(
      'redirect:/sign-in',
    );
  });
});
