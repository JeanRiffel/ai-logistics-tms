import type { CreateOrderRequest, Order } from '@tms/shared';
import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from './index.js';

const request: CreateOrderRequest = {
  source: 'manual',
  externalReference: 'PED-1',
  recipient: { name: 'Cliente Demo', document: '12345678909' },
  deliveryAddress: {
    street: 'Rua Exemplo',
    number: '1',
    district: 'Centro',
    city: 'Sao Paulo',
    state: 'SP',
    cep: '01310100',
  },
  items: [
    { sku: 'BOOK-01', description: 'Livro', quantity: 1, unitValueCents: 6990 },
  ] as CreateOrderRequest['items'],
  declaredValueCents: 6990,
};

const order: Order = {
  id: '3f0c8a54-6a53-4a9b-9a1e-0d8f3f9a2b10',
  source: 'manual',
  externalReference: 'PED-1',
  status: 'pending_data',
  recipient: { name: 'Cliente Demo', document: '12345678909', email: null, phone: null },
  deliveryAddress: { ...request.deliveryAddress, complement: null },
  items: [
    {
      sku: 'BOOK-01',
      description: 'Livro',
      quantity: 1,
      unitValueCents: 6990,
      weightGrams: null,
      lengthMm: null,
      widthMm: null,
      heightMm: null,
    },
  ],
  declaredValueCents: 6990,
  receivedAt: '2026-01-10T12:00:00.000Z',
  updatedAt: '2026-01-10T12:00:00.000Z',
};

function respond(body: unknown, status = 200) {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
  return { fetch, client: createApiClient({ baseUrl: 'http://api.test', fetch }) };
}

describe('orders resource', () => {
  it('lists by status and page', async () => {
    const page = { items: [order], total: 1, limit: 20, offset: 0 };
    const { fetch, client } = respond(page);

    await expect(client.orders.list({ status: 'pending_data', limit: 20 })).resolves.toEqual(page);
    expect(fetch.mock.calls[0]?.[0]).toBe(
      'http://api.test/api/v1/orders?status=pending_data&limit=20',
    );
  });

  it('gets one order', async () => {
    const { fetch, client } = respond(order);

    await expect(client.orders.get(order.id)).resolves.toEqual(order);
    expect(fetch.mock.calls[0]?.[0]).toBe(`http://api.test/api/v1/orders/${order.id}`);
  });

  it('creates an order', async () => {
    const { fetch, client } = respond(order, 201);

    await client.orders.create(request);

    expect(fetch).toHaveBeenCalledWith(
      'http://api.test/api/v1/orders',
      expect.objectContaining({ method: 'POST', body: JSON.stringify(request) }),
    );
  });
});

describe('orders summary', () => {
  it('sends the period and validates the counts', async () => {
    const summary = {
      byStatus: { received: 0, pending_data: 1, ready_to_ship: 2, shipped: 3, cancelled: 0 },
      received: {
        period: { from: '2026-12-16T03:00:00.000Z', to: '2026-12-17T03:00:00.000Z' },
        count: 4,
      },
    };
    const { fetch, client } = respond(summary);

    await expect(
      client.orders.summary({ from: '2026-12-16T00:00:00-03:00', to: '2026-12-17T00:00:00-03:00' }),
    ).resolves.toEqual(summary);
    const url = new URL(String(fetch.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/api/v1/orders/summary');
    expect(url.searchParams.get('from')).toBe('2026-12-16T00:00:00-03:00');
    expect(url.searchParams.get('to')).toBe('2026-12-17T00:00:00-03:00');
  });

  it('refuses a summary that misses a status', async () => {
    const { client } = respond({
      byStatus: { received: 0 },
      received: {
        period: { from: '2026-12-16T03:00:00.000Z', to: '2026-12-17T03:00:00.000Z' },
        count: 0,
      },
    });

    await expect(
      client.orders.summary({ from: '2026-12-16T03:00:00Z', to: '2026-12-17T03:00:00Z' }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});

describe('orders cancel', () => {
  it('posts an empty JSON body and returns the cancelled order', async () => {
    const { fetch, client } = respond({ ...order, status: 'cancelled' });

    await expect(client.orders.cancel(order.id)).resolves.toMatchObject({ status: 'cancelled' });
    expect(fetch).toHaveBeenCalledWith(
      `http://api.test/api/v1/orders/${order.id}/cancel`,
      expect.objectContaining({ method: 'POST', body: '{}' }),
    );
  });
});
