import { ApiErrorResponseSchema } from '@tms/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { buildSignedInTestApp } from '../../testing/build-test-app.js';
import type { AppInstance } from './types.js';

describe('rate limiting', () => {
  let app: AppInstance;

  afterEach(async () => {
    await app.close();
  });

  async function appWithLimit(env: NodeJS.ProcessEnv = {}) {
    app = await buildSignedInTestApp(undefined, { RATE_LIMIT_MAX: '3', ...env });
    app.get('/test/limited', async () => ({ ok: true }));
    return app;
  }

  it('lets requests through while under the limit', async () => {
    await appWithLimit();

    for (let i = 0; i < 3; i++) {
      const response = await app.inject({ method: 'GET', url: '/test/limited' });
      expect(response.statusCode).toBe(200);
    }
  });

  it('answers 429 in the API error envelope once the limit is exceeded', async () => {
    await appWithLimit();
    for (let i = 0; i < 3; i++) await app.inject({ method: 'GET', url: '/test/limited' });

    const response = await app.inject({ method: 'GET', url: '/test/limited' });

    expect(response.statusCode).toBe(429);
    const body = ApiErrorResponseSchema.parse(response.json());
    expect(body.error.code).toBe('RATE_LIMITED');
    expect(body.error.requestId).toBeTruthy();
    expect(response.headers['retry-after']).toBeDefined();
  });

  it('counts each client separately', async () => {
    await appWithLimit({ TRUST_PROXY: '127.0.0.1' });
    const request = (ip: string) =>
      app.inject({
        method: 'GET',
        url: '/test/limited',
        headers: { 'x-forwarded-for': ip },
      });
    for (let i = 0; i < 3; i++) await request('203.0.113.1');

    expect((await request('203.0.113.1')).statusCode).toBe(429);
    expect((await request('203.0.113.2')).statusCode).toBe(200);
  });

  it('ignores X-Forwarded-For when no proxy is trusted', async () => {
    await appWithLimit();
    const request = (ip: string) =>
      app.inject({ method: 'GET', url: '/test/limited', headers: { 'x-forwarded-for': ip } });
    for (let i = 0; i < 3; i++) await request('203.0.113.1');

    // A spoofed address must not earn a fresh bucket.
    expect((await request('203.0.113.99')).statusCode).toBe(429);
  });

  it('keys clients by the address a hop-count proxy forwarded', async () => {
    await appWithLimit({ TRUST_PROXY: '1' });
    const request = (ip: string) =>
      app.inject({ method: 'GET', url: '/test/limited', headers: { 'x-forwarded-for': ip } });
    for (let i = 0; i < 3; i++) await request('203.0.113.1');

    expect((await request('203.0.113.1')).statusCode).toBe(429);
    expect((await request('203.0.113.2')).statusCode).toBe(200);
  });

  it('never throttles the health check', async () => {
    await appWithLimit();

    for (let i = 0; i < 10; i++) {
      const response = await app.inject({ method: 'GET', url: '/health' });
      expect(response.statusCode).toBe(200);
    }
  });

  it('can be disabled', async () => {
    await appWithLimit({ RATE_LIMIT_ENABLED: 'false' });

    for (let i = 0; i < 10; i++) {
      const response = await app.inject({ method: 'GET', url: '/test/limited' });
      expect(response.statusCode).toBe(200);
    }
  });
});
