import { HealthCheckResponseSchema } from '@tms/shared';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppInstance } from '../../../shared/http/types.js';
import { buildTestApp, createFakeDatabase } from '../../../testing/build-test-app.js';

describe('GET /health', () => {
  let app: AppInstance;

  afterEach(async () => {
    await app.close();
  });

  it('returns 200 and a contract-compliant report when the database is up', async () => {
    app = await buildTestApp();

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    const body = HealthCheckResponseSchema.parse(response.json());
    expect(body).toMatchObject({
      status: 'ok',
      version: '1.2.3-test',
      checks: { database: { status: 'up' } },
    });
  });

  it('returns 503 with a degraded report when the database is down', async () => {
    const database = createFakeDatabase();
    database.ping.mockRejectedValue(new Error('connection refused'));
    app = await buildTestApp(database);

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      status: 'degraded',
      checks: { database: { status: 'down' } },
    });
  });
});
