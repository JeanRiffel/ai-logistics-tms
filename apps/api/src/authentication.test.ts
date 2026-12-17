import { ApiErrorResponseSchema } from '@tms/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createInMemoryIdentityRepository } from './modules/identity/index.js';
import {
  buildSignedInTestApp,
  buildTestApp,
  createFakeDatabase,
} from './testing/build-test-app.js';
import { PUBLIC_ROUTES } from './shared/http/authentication.js';
import type { AppInstance } from './shared/http/types.js';

const ID = '6f9619ff-8b86-4d01-b42d-00cf4fc964ff';

/** Every documented route, from the OpenAPI document, so a new route is covered by itself. */
async function documentedRoutes() {
  const app = await buildTestApp();
  await app.ready();
  const paths = app.swagger().paths ?? {};
  await app.close();
  return Object.entries(paths).flatMap(([path, operations]) =>
    Object.keys(operations ?? {}).map((method) => ({
      method: method.toUpperCase() as 'GET' | 'POST' | 'PATCH',
      path,
    })),
  );
}

const routes = await documentedRoutes();
const isPublic = ({ method, path }: { method: string; path: string }) =>
  PUBLIC_ROUTES.has(`${method} ${path.replace(/\{(\w+)\}/g, ':$1')}`);
const protectedRoutes = routes.filter((route) => !isPublic(route));

describe('authentication at the HTTP edge', () => {
  let app: AppInstance;

  beforeEach(async () => {
    app = await buildTestApp(undefined, {}, { identity: createInMemoryIdentityRepository() });
  });
  afterEach(() => app.close());

  const request = (
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    headers: Record<string, string> = {},
  ) =>
    app.inject({
      method,
      url: path.replace(/\{\w+\}/g, ID),
      headers,
      ...(method !== 'GET' && { payload: {} }),
    });

  it('knows the routes it is protecting', () => {
    expect(routes.filter(isPublic).map((r) => `${r.method} ${r.path}`)).toEqual(
      expect.arrayContaining(['GET /health', 'POST /api/v1/auth/sessions']),
    );
    expect(protectedRoutes.length).toBeGreaterThan(25);
  });

  it.each(protectedRoutes)('answers 401 to $method $path without a session', async (route) => {
    const response = await request(route.method, route.path);

    expect(response.statusCode).toBe(401);
    expect(response.headers['www-authenticate']).toBe('Bearer');
    expect(ApiErrorResponseSchema.parse(response.json()).error.code).toBe('UNAUTHORIZED');
  });

  it.each([
    ['an unknown token', `Bearer ${'x'.repeat(43)}`],
    ['another scheme', 'Basic YWxhZGRpbjpvcGVuc2VzYW1l'],
  ])('answers 401 to %s', async (_name, authorization) => {
    expect((await request('GET', '/api/v1/orders', { authorization })).statusCode).toBe(401);
  });

  it('does not read the token from a cookie', async () => {
    const cookie = `tms_session=${'x'.repeat(43)}`;

    expect((await request('GET', '/api/v1/orders', { cookie })).statusCode).toBe(401);
  });

  it('refuses before reading the body', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      headers: { 'content-type': 'application/json' },
      payload: '{not json',
    });

    expect(response.statusCode).toBe(401);
  });

  it('leaves health, the documentation and unknown paths open', async () => {
    expect((await request('GET', '/health')).statusCode).toBe(200);
    expect((await request('GET', '/docs/json')).statusCode).toBe(200);
    expect((await request('GET', '/api/v1/nothing')).statusCode).toBe(404);
  });

  it('protects the documentation in production', async () => {
    const production = await buildTestApp(createFakeDatabase(), {
      NODE_ENV: 'production',
      OPENAPI_ENABLED: 'true',
    });

    expect((await production.inject({ url: '/docs/json' })).statusCode).toBe(401);
    await production.close();
  });

  it('counts refused requests in the rate limit', async () => {
    const limited = await buildTestApp(createFakeDatabase(), { RATE_LIMIT_MAX: '2' });
    const get = () => limited.inject({ url: '/api/v1/orders' });

    expect((await get()).statusCode).toBe(401);
    expect((await get()).statusCode).toBe(401);
    expect((await get()).statusCode).toBe(429);
    await limited.close();
  });

  it('lets a signed-in caller through', async () => {
    const signedIn = await buildSignedInTestApp();

    const response = await signedIn.inject({ url: '/api/v1/nothing' });
    const orders = await signedIn.inject({ url: '/api/v1/orders?limit=0' });

    expect(response.statusCode).toBe(404);
    // Past authentication, the query is validated.
    expect(orders.statusCode).toBe(400);
    await signedIn.close();
  });
});
