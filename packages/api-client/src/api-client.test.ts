import { describe, expect, it, vi } from 'vitest';
import { ApiClientError, ClientErrorCode, createApiClient } from './index.js';

const healthy = {
  status: 'ok',
  version: '0.0.0',
  uptimeSeconds: 12,
  timestamp: new Date().toISOString(),
  checks: { database: { status: 'up', latencyMs: 2 } },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('createApiClient', () => {
  it('calls the health endpoint and returns the parsed report', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(jsonResponse(healthy));
    const client = createApiClient({ baseUrl: 'http://api.test/', fetch });

    await expect(client.health.check()).resolves.toEqual(healthy);
    expect(fetch).toHaveBeenCalledWith(
      'http://api.test/health',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('accepts a degraded health report served with 503', async () => {
    const degraded = { ...healthy, status: 'degraded', checks: { database: { status: 'down' } } };
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(jsonResponse(degraded, 503));
    const client = createApiClient({ baseUrl: 'http://api.test', fetch });

    await expect(client.health.check()).resolves.toMatchObject({ status: 'degraded' });
  });

  it('maps API error envelopes to ApiClientError', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: 'NOT_FOUND', message: 'Route not found', requestId: 'req-1' } },
          404,
        ),
      );
    const client = createApiClient({ baseUrl: 'http://api.test', fetch });

    const error = await client.health.check().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiClientError);
    expect(error).toMatchObject({ status: 404, code: 'NOT_FOUND', requestId: 'req-1' });
  });

  it('rejects responses that violate the contract', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(jsonResponse({ status: 'weird' }));
    const client = createApiClient({ baseUrl: 'http://api.test', fetch });

    await expect(client.health.check()).rejects.toMatchObject({
      code: ClientErrorCode.InvalidResponse,
    });
  });

  it('wraps network failures', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new TypeError('fetch failed'));
    const client = createApiClient({ baseUrl: 'http://api.test', fetch });

    await expect(client.health.check()).rejects.toMatchObject({
      status: 0,
      code: ClientErrorCode.NetworkError,
    });
  });
});
