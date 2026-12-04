import { ApiErrorCode, type Carrier } from '@tms/shared';
import { describe, expect, it, vi } from 'vitest';
import { ClientErrorCode, createApiClient } from './index.js';

const carrier: Carrier = {
  id: '3f0c8a54-6a53-4a9b-9a1e-0d8f3f9a2b10',
  legalName: 'Transportes Exemplo Ltda',
  tradeName: null,
  cnpj: '11222333000181',
  active: true,
  createdAt: '2026-01-10T12:00:00.000Z',
  updatedAt: '2026-01-10T12:00:00.000Z',
};

function respond(body: unknown, status = 200, headers: Record<string, string> = {}) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', ...headers },
    }),
  );
  return { fetch, client: createApiClient({ baseUrl: 'http://api.test', fetch }) };
}

describe('carriers resource', () => {
  it('lists with only the given query parameters', async () => {
    const page = { items: [carrier], total: 1, limit: 20, offset: 0 };
    const { fetch, client } = respond(page);

    await expect(client.carriers.list({ active: false, limit: 20 })).resolves.toEqual(page);

    expect(fetch).toHaveBeenCalledWith(
      'http://api.test/api/v1/carriers?active=false&limit=20',
      expect.objectContaining({ method: 'GET', body: undefined }),
    );
  });

  it('gets one carrier', async () => {
    const { fetch, client } = respond(carrier);

    await expect(client.carriers.get(carrier.id)).resolves.toEqual(carrier);
    expect(fetch.mock.calls[0]?.[0]).toBe(`http://api.test/api/v1/carriers/${carrier.id}`);
  });

  it.each([
    ['create', 'POST', ''],
    ['update', 'PATCH', `/${carrier.id}`],
  ] as const)('%s sends a JSON body with %s', async (operation, method, suffix) => {
    const { fetch, client } = respond(carrier, operation === 'create' ? 201 : 200);
    const body = { legalName: carrier.legalName, cnpj: carrier.cnpj };

    await (operation === 'create'
      ? client.carriers.create(body)
      : client.carriers.update(carrier.id, body));

    expect(fetch).toHaveBeenCalledWith(
      `http://api.test/api/v1/carriers${suffix}`,
      expect.objectContaining({ method, body: JSON.stringify(body) }),
    );
    expect(fetch.mock.calls[0]?.[1]?.headers).toMatchObject({
      'content-type': 'application/json',
    });
  });

  it('cannot be redirected to another endpoint through the id', async () => {
    const { fetch, client } = respond(carrier);

    await client.carriers.get('a/../../health?x=1');

    expect(fetch.mock.calls[0]?.[0]).toBe(
      'http://api.test/api/v1/carriers/a%2F..%2F..%2Fhealth%3Fx%3D1',
    );
    expect(() => client.carriers.get('..')).toThrow(TypeError);
  });

  it('keeps validation details of a rejected request', async () => {
    const details = [{ path: 'body.cnpj', message: 'Not a valid CNPJ' }];
    const { client } = respond(
      { error: { code: 'INVALID_CNPJ', message: 'Invalid CNPJ', details, requestId: 'req-7' } },
      400,
    );

    await expect(client.carriers.create({ legalName: 'A', cnpj: '0' })).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_CNPJ',
      details,
      requestId: 'req-7',
    });
  });

  it('reports how long to wait when rate limited', async () => {
    const { client } = respond(
      { error: { code: ApiErrorCode.RateLimited, message: 'Slow down' } },
      429,
      { 'retry-after': '42', 'x-request-id': 'req-9' },
    );

    await expect(client.carriers.list()).rejects.toMatchObject({
      status: 429,
      retryAfterSeconds: 42,
      requestId: 'req-9',
    });
  });

  it('keeps the request id of a response that is not the API envelope', async () => {
    const { client } = respond('Bad gateway', 502, { 'x-request-id': 'req-3' });

    await expect(client.carriers.list()).rejects.toMatchObject({
      status: 502,
      code: ClientErrorCode.UnexpectedStatus,
      requestId: 'req-3',
    });
  });

  it('wraps a connection lost while reading the body', async () => {
    const body = new ReadableStream({
      start: (controller) => controller.error(new TypeError('terminated')),
    });
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(body));
    const client = createApiClient({ baseUrl: 'http://api.test', fetch });

    await expect(client.carriers.list()).rejects.toMatchObject({
      code: ClientErrorCode.NetworkError,
    });
  });
});
