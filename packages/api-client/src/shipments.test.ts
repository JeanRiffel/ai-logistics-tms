import type { Shipment } from '@tms/shared';
import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from './index.js';

const ID = '3f0c8a54-6a53-4a9b-9a1e-0d8f3f9a2b10';
const shipment: Shipment = {
  id: ID,
  orderId: ID,
  quotationId: ID,
  quoteId: ID,
  status: 'created',
  carrier: { id: ID, name: 'Carrier', serviceCode: 'standard', serviceName: 'Standard' },
  parcel: { weightGrams: 900, lengthMm: 230, widthMm: 160, heightMm: 40 },
  destination: {
    recipientName: 'Maria Souza',
    street: 'Avenida Paulista',
    number: '1000',
    complement: null,
    district: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
    cep: '01310100',
  },
  agreedPriceCents: 2590,
  promisedBy: '2026-01-15T12:00:00.000Z',
  trackingCode: null,
  dispatchedAt: null,
  deliveredAt: null,
  createdAt: '2026-01-10T12:00:00.000Z',
  updatedAt: '2026-01-10T12:00:00.000Z',
};
const BASE = 'http://api.test/api/v1/shipments';

function respond(body: unknown, status = 200) {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
  return { fetch, client: createApiClient({ baseUrl: 'http://api.test', fetch }) };
}

describe('shipments resource', () => {
  it('lists with the given filters', async () => {
    const page = { items: [shipment], total: 1, limit: 20, offset: 0 };
    const { fetch, client } = respond(page);

    await expect(client.shipments.list({ orderId: ID, status: 'created' })).resolves.toEqual(page);
    expect(fetch.mock.calls[0]?.[0]).toBe(`${BASE}?orderId=${ID}&status=created`);
  });

  it('gets one shipment', async () => {
    const { fetch, client } = respond(shipment);

    await expect(client.shipments.get(ID)).resolves.toEqual(shipment);
    expect(fetch.mock.calls[0]?.[0]).toBe(`${BASE}/${ID}`);
  });

  it('creates a shipment from a quotation', async () => {
    const { fetch, client } = respond(shipment, 201);

    await client.shipments.create({ quotationId: ID });

    expect(fetch.mock.calls[0]?.[0]).toBe(BASE);
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ quotationId: ID }),
    });
  });

  it('dispatches with the tracking code', async () => {
    const dispatched = { ...shipment, status: 'dispatched', trackingCode: 'BR123' };
    const { fetch, client } = respond(dispatched);

    await expect(client.shipments.dispatch(ID, { trackingCode: 'BR123' })).resolves.toEqual(
      dispatched,
    );
    expect(fetch.mock.calls[0]?.[0]).toBe(`${BASE}/${ID}/dispatch`);
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ trackingCode: 'BR123' }),
    });
  });

  it('rejects a response that breaks the contract', async () => {
    const { client } = respond({ ...shipment, status: 'flying' });

    await expect(client.shipments.get(ID)).rejects.toThrow();
  });
});

describe('tracking resource', () => {
  it('gets the timeline of a shipment', async () => {
    const timeline = {
      shipmentId: ID,
      shipmentStatus: 'dispatched',
      trackingCode: 'BR1',
      events: [],
    };
    const { fetch, client } = respond(timeline);

    await expect(client.tracking.timeline(ID)).resolves.toEqual(timeline);
    expect(fetch.mock.calls[0]?.[0]).toBe(`${BASE}/${ID}/tracking`);
  });

  it('rejects an event whose status the contract does not know', async () => {
    const event = {
      id: ID,
      shipmentId: ID,
      carrierId: ID,
      trackingCode: 'BR1',
      carrierStatus: 'x',
      normalizedStatus: 'teleported',
      occurredAt: '2026-01-11T09:00:00.000Z',
      recordedAt: '2026-01-11T09:00:00.000Z',
      location: null,
      source: 'mock',
      rawReference: null,
    };
    const { client } = respond({
      shipmentId: ID,
      shipmentStatus: 'dispatched',
      trackingCode: 'BR1',
      events: [event],
    });

    await expect(client.tracking.timeline(ID)).rejects.toThrow();
  });
});

describe('shipments summary', () => {
  it('sends the period and returns the counts', async () => {
    const summary = {
      byStatus: {
        created: 1,
        dispatched: 2,
        in_transit: 0,
        out_for_delivery: 0,
        delivered: 5,
        returning: 0,
        returned: 0,
        lost: 0,
        cancelled: 0,
      },
      delivered: {
        period: { from: '2026-12-10T03:00:00.000Z', to: '2026-12-17T03:00:00.000Z' },
        count: 5,
        onTime: 4,
      },
    };
    const { fetch, client } = respond(summary);

    await expect(
      client.shipments.summary({ from: '2026-12-10T03:00:00Z', to: '2026-12-17T03:00:00Z' }),
    ).resolves.toEqual(summary);
    expect(fetch.mock.calls[0]?.[0]).toBe(
      'http://api.test/api/v1/shipments/summary?from=2026-12-10T03%3A00%3A00Z&to=2026-12-17T03%3A00%3A00Z',
    );
  });
});

describe('shipments cancel', () => {
  it('posts an empty JSON body and returns the cancelled shipment', async () => {
    const { fetch, client } = respond({ ...shipment, status: 'cancelled' });

    await expect(client.shipments.cancel(shipment.id)).resolves.toMatchObject({
      status: 'cancelled',
    });
    expect(fetch).toHaveBeenCalledWith(
      `http://api.test/api/v1/shipments/${shipment.id}/cancel`,
      expect.objectContaining({ method: 'POST', body: '{}' }),
    );
  });
});
