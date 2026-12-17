import { describe, expect, it } from 'vitest';
import { createAiAssistant, type CallerContext } from '../index.js';
import { InMemoryToolAuditSink } from '../infrastructure/in-memory-tool-audit-sink.js';
import { createReadTools } from './read-tools.js';

const NOW = new Date('2026-12-02T12:00:00.000Z');
const ID = (n: number) => `6f1c1d4e-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SHIPMENT = ID(1);
const EVENT = ID(2);
const OCCURRENCE = ID(3);
const ORDER = ID(4);
const CARRIER = ID(5);
const QUOTATION = ID(6);
const UNKNOWN = ID(99);

const caller: CallerContext = {
  callerId: 'assistant-1',
  kind: 'ai_assistant',
  onBehalfOf: 'ana',
  permissions: [
    'orders:read',
    'carriers:read',
    'freight:read',
    'shipments:read',
    'tracking:read',
    'occurrences:read',
  ],
};

const shipment = {
  id: SHIPMENT,
  orderId: ORDER,
  carrierId: CARRIER,
  trackingCode: 'BR123456789',
  status: 'in_transit' as const,
};
const occurrence = {
  id: OCCURRENCE,
  shipmentId: SHIPMENT,
  type: 'delay' as const,
  severity: 'medium' as const,
  status: 'open' as const,
  assignee: null,
};

function build() {
  const audit = new InMemoryToolAuditSink();
  const listed: unknown[] = [];
  const assistant = createAiAssistant({
    audit,
    now: () => NOW,
    orders: {
      findOrder: (_caller, id) =>
        Promise.resolve(
          id === ORDER
            ? {
                id: ORDER,
                status: 'shipped',
                recipient: {
                  name: 'Maria Silva',
                  document: '12345678901',
                  email: 'maria@example.com',
                  phone: '11999999999',
                },
                deliveryAddress: {
                  street: 'Rua A',
                  number: '10',
                  complement: null,
                  district: 'Centro',
                  city: 'São Paulo',
                  state: 'SP',
                  cep: '01001000',
                },
                items: [
                  {
                    sku: 'A',
                    description: 'Item',
                    quantity: 1,
                    unitValueCents: 1000,
                    weightGrams: 100,
                    lengthMm: 10,
                    widthMm: 10,
                    heightMm: 10,
                  },
                ],
                declaredValueCents: 1000,
              }
            : null,
        ),
    },
    carriers: {
      findCarrier: (_caller, id) =>
        Promise.resolve(
          id === CARRIER
            ? {
                id: CARRIER,
                legalName: 'Rapido Transportes Ltda',
                tradeName: 'Rapido',
                cnpj: '11222333000181',
                active: true,
              }
            : null,
        ),
    },
    freight: {
      findQuotation: (_caller, id) =>
        Promise.resolve(
          id === QUOTATION
            ? {
                id: QUOTATION,
                orderId: ORDER,
                status: 'selected' as const,
                request: {
                  destinationCep: '01001000',
                  weightGrams: 100,
                  lengthMm: 10,
                  widthMm: 10,
                  heightMm: 10,
                  declaredValueCents: 1000,
                },
                selectedQuote: {
                  quoteId: ID(7),
                  carrierId: CARRIER,
                  serviceCode: 'EXP',
                  serviceName: 'Express',
                  priceCents: 2500,
                  leadTimeBusinessDays: 2,
                  validUntil: NOW,
                },
              }
            : null,
        ),
    },
    shipments: {
      findShipment: (_caller, id) => Promise.resolve(id === SHIPMENT ? shipment : null),
    },
    tracking: {
      listShipmentTimeline: (_caller, id) =>
        Promise.resolve(
          id === SHIPMENT
            ? [
                {
                  id: EVENT,
                  shipmentId: SHIPMENT,
                  carrierStatus: 'Em trânsito',
                  normalizedStatus: 'in_transit' as const,
                  occurredAt: NOW,
                  location: 'São Paulo/SP',
                },
              ]
            : [],
        ),
    },
    occurrences: {
      findOccurrence: (_caller, id) => Promise.resolve(id === OCCURRENCE ? occurrence : null),
      listOccurrences: (_caller, criteria) => {
        listed.push(criteria);
        return Promise.resolve({ items: [occurrence], total: 1 });
      },
    },
  });
  return { assistant, audit, listed };
}

describe('read tools', () => {
  it('registers the initial read-only set under stable names', () => {
    const { assistant } = build();
    const tools = assistant.tools.describe();
    expect(tools.map((tool) => tool.name)).toEqual([
      'orders.get',
      'carriers.get',
      'freight.get_quotation',
      'shipments.get',
      'tracking.get_timeline',
      'occurrences.get',
      'occurrences.list',
    ]);
    expect(tools.every((tool) => tool.effect === 'read' && tool.description.length > 0)).toBe(true);
  });

  it('declares an explicit effect and permission on every tool', () => {
    const { assistant } = build();
    const dummy = { now: () => NOW } as never;
    for (const tool of createReadTools(dummy)) {
      expect(tool.effect).toBe('read');
      expect(tool.requires).toMatch(/^[a-z]+:read$/);
    }
    expect(assistant.tools.describe()).toHaveLength(createReadTools(dummy).length);
  });

  it('gets an order without personal data beyond the recipient name', async () => {
    const { assistant } = build();
    const result = await assistant.tools.execute(
      { name: 'orders.get', arguments: { id: ORDER } },
      caller,
    );
    expect(result).toEqual({
      ok: true,
      data: {
        id: ORDER,
        status: 'shipped',
        recipientName: 'Maria Silva',
        deliveryCity: 'São Paulo',
        deliveryState: 'SP',
        deliveryCep: '01001000',
        itemCount: 1,
        declaredValueCents: 1000,
      },
      evidence: [{ module: 'orders', type: 'order', id: ORDER, observedAt: NOW.toISOString() }],
    });
    const text = JSON.stringify(result);
    for (const secret of ['12345678901', 'maria@example.com', '11999999999']) {
      expect(text).not.toContain(secret);
    }
  });

  it('gets a carrier without its CNPJ', async () => {
    const { assistant } = build();
    const result = await assistant.tools.execute(
      { name: 'carriers.get', arguments: { id: CARRIER } },
      caller,
    );
    expect(result).toMatchObject({ ok: true, data: { id: CARRIER, name: 'Rapido', active: true } });
    expect(JSON.stringify(result)).not.toContain('11222333000181');
  });

  it('gets a quotation with its selected quote', async () => {
    const { assistant } = build();
    const result = await assistant.tools.execute(
      { name: 'freight.get_quotation', arguments: { id: QUOTATION } },
      caller,
    );
    expect(result).toMatchObject({
      ok: true,
      data: {
        status: 'selected',
        selectedQuote: { serviceName: 'Express', priceCents: 2500, leadTimeBusinessDays: 2 },
      },
    });
  });

  it('gets a shipment', async () => {
    const { assistant } = build();
    const result = await assistant.tools.execute(
      { name: 'shipments.get', arguments: { id: SHIPMENT } },
      caller,
    );
    expect(result).toMatchObject({
      ok: true,
      data: shipment,
      evidence: [{ module: 'shipments', id: SHIPMENT, label: 'BR123456789' }],
    });
  });

  it('gets a timeline with one evidence reference per event', async () => {
    const { assistant } = build();
    const result = await assistant.tools.execute(
      { name: 'tracking.get_timeline', arguments: { shipmentId: SHIPMENT } },
      caller,
    );
    expect(result).toMatchObject({
      ok: true,
      data: {
        shipmentId: SHIPMENT,
        events: [
          {
            id: EVENT,
            normalizedStatus: 'in_transit',
            occurredAt: NOW.toISOString(),
            location: 'São Paulo/SP',
          },
        ],
      },
      evidence: [{ module: 'tracking', type: 'tracking_event', id: EVENT }],
    });
  });

  it('gets and lists occurrences, applying defaults to the list', async () => {
    const { assistant, listed } = build();
    expect(
      await assistant.tools.execute(
        { name: 'occurrences.get', arguments: { id: OCCURRENCE } },
        caller,
      ),
    ).toMatchObject({ ok: true, data: occurrence });

    const result = await assistant.tools.execute(
      { name: 'occurrences.list', arguments: { shipmentId: SHIPMENT, status: 'open' } },
      caller,
    );
    expect(result).toMatchObject({
      ok: true,
      data: { total: 1, items: [occurrence] },
      evidence: [{ module: 'occurrences', id: OCCURRENCE }],
    });
    expect(listed).toEqual([{ shipmentId: SHIPMENT, status: 'open', limit: 20, offset: 0 }]);
  });

  it.each([
    ['orders.get', { id: UNKNOWN }],
    ['carriers.get', { id: UNKNOWN }],
    ['freight.get_quotation', { id: UNKNOWN }],
    ['shipments.get', { id: UNKNOWN }],
    ['tracking.get_timeline', { shipmentId: UNKNOWN }],
    ['occurrences.get', { id: UNKNOWN }],
  ])('%s reports NOT_FOUND for an unknown id', async (name, args) => {
    const { assistant } = build();
    expect(await assistant.tools.execute({ name, arguments: args }, caller)).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
  });

  it('rejects a malformed id and an out-of-range limit before calling any module', async () => {
    const { assistant, listed } = build();
    expect(
      await assistant.tools.execute({ name: 'orders.get', arguments: { id: 'abc' } }, caller),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });
    expect(
      await assistant.tools.execute(
        { name: 'occurrences.list', arguments: { limit: 500 } },
        caller,
      ),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });
    expect(listed).toEqual([]);
  });

  it('denies a caller that lacks the tool permission', async () => {
    const { assistant, audit } = build();
    const result = await assistant.tools.execute(
      { name: 'orders.get', arguments: { id: ORDER } },
      { ...caller, permissions: ['shipments:read'] },
    );
    expect(result).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    expect(audit.records.at(-1)).toMatchObject({ tool: 'orders.get', outcome: 'denied' });
  });
});
