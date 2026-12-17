import { ApiErrorResponseSchema } from '@tms/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { buildSignedInTestApp } from '../../testing/build-test-app.js';
import type { AppInstance } from './types.js';

describe('requireJsonContentType', () => {
  let app: AppInstance;
  const handler = vi.fn(async () => ({ ok: true }));

  beforeEach(async () => {
    handler.mockClear();
    app = await buildSignedInTestApp();
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      app.route({
        method,
        url: '/test/write',
        schema: { body: z.strictObject({}) },
        handler,
      });
    }
    app.get('/test/read', handler);
  });

  afterEach(async () => {
    await app.close();
  });

  it.each([
    ['text/plain', ''],
    ['text/plain', '{}'],
    ['application/x-www-form-urlencoded', 'a=1'],
    ['multipart/form-data; boundary=x', '--x--'],
  ])(
    'refuses a cross-site simple request (%s) with 415 before running the route',
    async (type, payload) => {
      const response = await app.inject({
        method: 'POST',
        url: '/test/write',
        headers: { 'content-type': type },
        payload,
      });

      expect(response.statusCode).toBe(415);
      expect(ApiErrorResponseSchema.parse(response.json()).error).toMatchObject({
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'State-changing requests must be sent with content-type: application/json',
      });
      expect(handler).not.toHaveBeenCalled();
    },
  );

  it('refuses a state-changing request without a content type', async () => {
    const response = await app.inject({ method: 'POST', url: '/test/write' });
    expect(response.statusCode).toBe(415);
    expect(handler).not.toHaveBeenCalled();
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'] as const)(
    'accepts %s with application/json, parameters and case ignored',
    async (method) => {
      for (const type of ['application/json', 'Application/JSON; charset=utf-8']) {
        const response = await app.inject({
          method,
          url: '/test/write',
          headers: { 'content-type': type },
          payload: '{}',
        });
        expect(response.statusCode).toBe(200);
      }
    },
  );

  it('leaves reads and unknown routes alone', async () => {
    expect((await app.inject({ method: 'GET', url: '/test/read' })).statusCode).toBe(200);
    const unknown = await app.inject({
      method: 'POST',
      url: '/test/missing',
      headers: { 'content-type': 'text/plain' },
      payload: '',
    });
    expect(unknown.statusCode).toBe(404);
  });
});
