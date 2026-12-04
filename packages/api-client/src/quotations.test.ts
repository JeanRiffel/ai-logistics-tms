import type { Quotation } from '@tms/shared';
import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from './index.js';

const ID = '3f0c8a54-6a53-4a9b-9a1e-0d8f3f9a2b10';
const quotation: Quotation = {
  id: ID,
  orderId: ID,
  status: 'no_quote',
  request: {
    destinationCep: '01310100',
    weightGrams: 900,
    lengthMm: 230,
    widthMm: 160,
    heightMm: 40,
    declaredValueCents: 13980,
  },
  quotes: [],
  selectedQuoteId: null,
  createdAt: '2026-01-10T12:00:00.000Z',
  updatedAt: '2026-01-10T12:00:00.000Z',
};
const BASE = 'http://api.test/api/v1/quotations';

function respond(body: unknown, status = 200) {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
  return { fetch, client: createApiClient({ baseUrl: 'http://api.test', fetch }) };
}

describe('quotations resource', () => {
  it('lists with the given filters', async () => {
    const page = { items: [quotation], total: 1, limit: 20, offset: 0 };
    const { fetch, client } = respond(page);

    await expect(client.quotations.list({ orderId: ID, status: 'quoted' })).resolves.toEqual(page);
    expect(fetch.mock.calls[0]?.[0]).toBe(`${BASE}?orderId=${ID}&status=quoted`);
  });

  it('gets one quotation with the requested ranking', async () => {
    const { fetch, client } = respond(quotation);

    await client.quotations.get(ID, { rankBy: 'fastest' });

    expect(fetch.mock.calls[0]?.[0]).toBe(`${BASE}/${ID}?rankBy=fastest`);
  });

  it.each([
    ['create', BASE, { orderId: ID }, 201],
    ['select', `${BASE}/${ID}/select`, { quoteId: ID }, 200],
  ] as const)('posts to %s', async (operation, url, body, status) => {
    const { fetch, client } = respond(quotation, status);

    await (operation === 'create'
      ? client.quotations.create({ orderId: ID })
      : client.quotations.select(ID, { quoteId: ID }));

    expect(fetch.mock.calls[0]?.[0]).toBe(url);
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', body: JSON.stringify(body) });
  });
});
