import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildSignedInTestApp,
  buildTestApp,
  createFakeDatabase,
} from '../../testing/build-test-app.js';

describe('OpenAPI documentation routes', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it('serves the OpenAPI document by default outside production', async () => {
    app = await buildTestApp();

    const response = await app.inject({ method: 'GET', url: '/docs/json' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ openapi: '3.1.0' });
  });

  it('does not expose the documentation by default in production', async () => {
    app = await buildTestApp(createFakeDatabase(), { NODE_ENV: 'production' });

    const json = await app.inject({ method: 'GET', url: '/docs/json' });
    const ui = await app.inject({ method: 'GET', url: '/docs' });

    expect(json.statusCode).toBe(404);
    expect(ui.statusCode).toBe(404);
  });

  it('exposes the documentation in production only when enabled, and to sessions', async () => {
    app = await buildSignedInTestApp(createFakeDatabase(), {
      NODE_ENV: 'production',
      OPENAPI_ENABLED: 'true',
    });

    const response = await app.inject({ method: 'GET', url: '/docs/json' });

    expect(response.statusCode).toBe(200);
  });

  it('can be disabled explicitly outside production', async () => {
    app = await buildTestApp(createFakeDatabase(), { OPENAPI_ENABLED: 'false' });

    const response = await app.inject({ method: 'GET', url: '/docs/json' });

    expect(response.statusCode).toBe(404);
  });
});
