import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { proxy } from './proxy';

const visit = (path: string, headers?: Record<string, string>) =>
  proxy(new NextRequest(`http://web.test${path}`, headers ? { headers } : {}));

const passes = (response: Response) => response.headers.get('x-middleware-next') === '1';

describe('proxy', () => {
  it('sends a visitor without a session cookie to sign in', () => {
    const response = visit('/orders?status=ready');

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('http://web.test/sign-in');
  });

  it('lets the sign-in page and visitors with the cookie through', () => {
    expect(passes(visit('/sign-in'))).toBe(true);
    expect(passes(visit('/orders', { cookie: 'tms_session=token' }))).toBe(true);
  });

  it('leaves Server Actions to the API, which answers them', () => {
    expect(passes(visit('/orders/new', { 'next-action': 'abc' }))).toBe(true);
  });
});
