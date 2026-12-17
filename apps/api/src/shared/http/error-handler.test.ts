import { ApiErrorResponseSchema } from '@tms/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { BusinessRuleViolationError, NotFoundError } from '../errors/application-error.js';
import { buildSignedInTestApp } from '../../testing/build-test-app.js';
import type { AppInstance } from './types.js';

describe('error handling', () => {
  let app: AppInstance;

  beforeEach(async () => {
    app = await buildSignedInTestApp();
    app.post(
      '/test/validated',
      { schema: { body: z.object({ zipCode: z.string().regex(/^\d{8}$/) }) } },
      async () => ({ ok: true }),
    );
    app.get('/test/not-found', async () => {
      throw new NotFoundError('Shipment', 'SHP-1');
    });
    app.get('/test/business-rule', async () => {
      throw new BusinessRuleViolationError('Shipment already dispatched', {
        code: 'SHIPMENT_ALREADY_DISPATCHED',
      });
    });
    app.get('/test/crash', async () => {
      throw new Error('secret connection string leaked');
    });
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns 400 with field-level details when validation fails', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/test/validated',
      payload: { zipCode: 'abc' },
    });

    expect(response.statusCode).toBe(400);
    const body = ApiErrorResponseSchema.parse(response.json());
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.details).toEqual([expect.objectContaining({ path: 'body.zipCode' })]);
  });

  it('maps application errors to their HTTP status and code', async () => {
    const notFound = await app.inject({ method: 'GET', url: '/test/not-found' });
    expect(notFound.statusCode).toBe(404);
    expect(notFound.json()).toMatchObject({
      error: { code: 'NOT_FOUND', message: "Shipment 'SHP-1' was not found" },
    });

    const rule = await app.inject({ method: 'GET', url: '/test/business-rule' });
    expect(rule.statusCode).toBe(422);
    expect(rule.json()).toMatchObject({ error: { code: 'SHIPMENT_ALREADY_DISPATCHED' } });
  });

  it('hides internal details of unexpected errors', async () => {
    const response = await app.inject({ method: 'GET', url: '/test/crash' });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({ error: { code: 'INTERNAL_ERROR' } });
    expect(response.body).not.toContain('secret');
  });

  it('returns the error envelope for unknown routes and echoes the request id', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/does-not-exist',
      headers: { 'x-request-id': 'trace-123' },
    });

    expect(response.statusCode).toBe(404);
    expect(response.headers['x-request-id']).toBe('trace-123');
    expect(response.json()).toMatchObject({ error: { code: 'NOT_FOUND', requestId: 'trace-123' } });
  });

  it('names the unknown route without its query string', async () => {
    const response = await app.inject({ method: 'GET', url: '/does-not-exist?token=abc&x=1' });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      error: { code: 'NOT_FOUND', message: 'Route GET /does-not-exist not found' },
    });
    expect(response.body).not.toContain('abc');
  });
});
