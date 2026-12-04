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
