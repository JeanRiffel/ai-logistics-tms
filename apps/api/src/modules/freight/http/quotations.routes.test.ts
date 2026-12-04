import {
  ApiErrorResponseSchema,
  ListQuotationsResponseSchema,
  QuotationSchema,
  type Quotation,
} from '@tms/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppInstance } from '../../../shared/http/types.js';
import type { CarrierSummary } from '../../carriers/index.js';
import type { OrderSummary } from '../../orders/index.js';
import { buildFreightApp } from '../testing/build-freight-app.js';

const BASE = '/quotations';
const CARRIER_IDS = [
  '6f1c1d4e-0000-4000-8000-0000000000c1',
  '6f1c1d4e-0000-4000-8000-0000000000c2',
];

let sequence = 0;
function orderSummary(overrides: Partial<OrderSummary> = {}, cep = '01310100'): OrderSummary {
  sequence += 1;
  return {
    id: `6f1c1d4e-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
    status: 'ready_to_ship',
    recipient: { name: 'Maria Silva', document: '12345678901', email: null, phone: null },
    deliveryAddress: {
      street: 'Av. Paulista',
      number: '1000',
      complement: null,
      district: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
      cep,
    },
    items: [
      {
        sku: 'SKU-1',
        description: 'Mouse',
        quantity: 1,
        unitValueCents: 5000,
        weightGrams: 300,
        lengthMm: 200,
        widthMm: 100,
        heightMm: 50,
      },
    ],
    declaredValueCents: 10000,
    ...overrides,
  };
}

describe('freight HTTP API', () => {
  let app: AppInstance;
  let orders: Map<string, OrderSummary>;
  let carriers: CarrierSummary[];

  beforeEach(async () => {
    orders = new Map();
    carriers = CARRIER_IDS.map((id, index) => ({
      id,
      legalName: `Carrier ${index}`,
      tradeName: null,
      cnpj: '',
      active: true,
    }));
    app = await buildFreightApp({ orders, carriers });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await app.close();
  });

  function createOrder(overrides: Partial<OrderSummary> = {}, cep?: string): string {
    const order = orderSummary(overrides, cep);
    orders.set(order.id, order);
    return order.id;
  }

  async function quote(orderId: string) {
    return app.inject({ method: 'POST', url: BASE, payload: { orderId } });
  }

  describe('POST /quotations', () => {
    it('quotes an order with every active carrier and returns ranked quotes', async () => {
      const response = await quote(createOrder());

      expect(response.statusCode).toBe(201);
      const body = QuotationSchema.parse(response.json());
      expect(body.status).toBe('quoted');
      expect(body.quotes).toHaveLength(4);
      const prices = body.quotes.map((q) => q.priceCents as number);
      expect(prices).toEqual([...prices].sort((a, b) => a - b));
      expect(body.quotes.map((q) => q.rank)).toEqual([1, 2, 3, 4]);
      expect(body.request).toMatchObject({ destinationCep: '01310100', weightGrams: 300 });
    });

    it('does not quote inactive carriers', async () => {
      carriers[0]!.active = false;

      const body = QuotationSchema.parse((await quote(createOrder())).json());
      expect(new Set(body.quotes.map((q) => q.carrierId))).toEqual(new Set([CARRIER_IDS[1]]));
    });

    it('reports provider failures as failed quotes: no coverage, carrier unavailable', async () => {
      const noCoverage = QuotationSchema.parse((await quote(createOrder({}, '99000000'))).json());
      expect(noCoverage.status).toBe('no_quote');
      expect(noCoverage.quotes.every((q) => q.failure?.code === 'NO_COVERAGE')).toBe(true);

      const down = QuotationSchema.parse((await quote(createOrder({}, '98000000'))).json());
      expect(down.status).toBe('no_quote');
      expect(down.quotes.map((q) => q.failure?.code)).toEqual([
        'CARRIER_UNAVAILABLE',
        'CARRIER_UNAVAILABLE',
      ]);
    });

    it('returns 404 for an unknown order, 422 for an order not ready, 400 for a bad body', async () => {
      const unknown = await quote('6f1c1d4e-0000-4000-8000-0000000000ff');
      expect(unknown.statusCode).toBe(404);

      const pendingId = createOrder({ status: 'pending_data' });
      const pending = await quote(pendingId);
      expect(pending.statusCode).toBe(422);
      expect(ApiErrorResponseSchema.parse(pending.json()).error.code).toBe('ORDER_NOT_QUOTABLE');

      const bad = await app.inject({ method: 'POST', url: BASE, payload: { orderId: 'x' } });
      expect(bad.statusCode).toBe(400);
      expect(ApiErrorResponseSchema.parse(bad.json()).error.details).toEqual([
        expect.objectContaining({ path: 'body.orderId' }),
      ]);
    });
  });

  describe('GET /quotations/:id', () => {
    it('ranks quotes by the requested criterion', async () => {
      const { id } = (await quote(createOrder())).json<Quotation>();

      const fastest = QuotationSchema.parse(
        (await app.inject({ method: 'GET', url: `${BASE}/${id}?rankBy=fastest` })).json(),
      );
      const days = fastest.quotes.map((q) => q.leadTimeBusinessDays as number);
      expect(days).toEqual([...days].sort((a, b) => a - b));
      expect(fastest.quotes[0]?.serviceCode).toBe('express');
    });

    it('returns 404 for unknown, 400 for malformed id or ranking', async () => {
      const unknown = await app.inject({
        method: 'GET',
        url: `${BASE}/6f1c1d4e-0000-4000-8000-0000000000ff`,
      });
      expect(unknown.statusCode).toBe(404);
      expect((await app.inject({ method: 'GET', url: `${BASE}/nope` })).statusCode).toBe(400);
      const { id } = (await quote(createOrder())).json<Quotation>();
      expect(
        (await app.inject({ method: 'GET', url: `${BASE}/${id}?rankBy=best` })).statusCode,
      ).toBe(400);
    });
  });

  describe('GET /quotations', () => {
    it('lists quotations filtered by order and status', async () => {
      const orderId = createOrder();
      await quote(orderId);
      await quote(orderId);
      await quote(createOrder({}, '99000000'));

      const byOrder = ListQuotationsResponseSchema.parse(
        (await app.inject({ method: 'GET', url: `${BASE}?orderId=${orderId}` })).json(),
      );
      expect(byOrder.total).toBe(2);
      const noQuote = ListQuotationsResponseSchema.parse(
        (await app.inject({ method: 'GET', url: `${BASE}?status=no_quote&limit=1` })).json(),
      );
      expect([noQuote.total, noQuote.items.length]).toEqual([1, 1]);
    });

    it.each(['status=bogus', 'orderId=x', 'limit=0'])('returns 400 for %s', async (query) => {
      expect((await app.inject({ method: 'GET', url: `${BASE}?${query}` })).statusCode).toBe(400);
    });
  });

  describe('POST /quotations/:id/select', () => {
    it('selects a quote when the ids are sent in uppercase', async () => {
      const quotation = (await quote(createOrder())).json<Quotation>();
      const [best] = quotation.quotes;

      const response = await app.inject({
        method: 'POST',
        url: `${BASE}/${quotation.id.toUpperCase()}/select`,
        payload: { quoteId: best!.id.toUpperCase() },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ id: quotation.id, selectedQuoteId: best!.id });
    });

    it('selects a quote and refuses a second selection', async () => {
      const quotation = (await quote(createOrder())).json<Quotation>();
      const [best, other] = quotation.quotes;

      const response = await app.inject({
        method: 'POST',
        url: `${BASE}/${quotation.id}/select`,
        payload: { quoteId: best!.id },
      });
      expect(response.statusCode).toBe(200);
      expect(QuotationSchema.parse(response.json())).toMatchObject({
        status: 'selected',
        selectedQuoteId: best!.id,
      });

      const again = await app.inject({
        method: 'POST',
        url: `${BASE}/${quotation.id}/select`,
        payload: { quoteId: other!.id },
      });
      expect(again.statusCode).toBe(409);
      expect(ApiErrorResponseSchema.parse(again.json()).error.code).toBe(
        'QUOTATION_ALREADY_SELECTED',
      );
    });

    it('returns 404 for an unknown quote, 422 for a failed one, 400 for a bad body', async () => {
      const failed = (await quote(createOrder({}, '99000000'))).json<Quotation>();
      const failedSelect = await app.inject({
        method: 'POST',
        url: `${BASE}/${failed.id}/select`,
        payload: { quoteId: failed.quotes[0]!.id },
      });
      expect(failedSelect.statusCode).toBe(422);
      expect(ApiErrorResponseSchema.parse(failedSelect.json()).error.code).toBe(
        'QUOTATION_HAS_NO_QUOTES',
      );

      const ok = (await quote(createOrder())).json<Quotation>();
      const unknown = await app.inject({
        method: 'POST',
        url: `${BASE}/${ok.id}/select`,
        payload: { quoteId: '6f1c1d4e-0000-4000-8000-0000000000ff' },
      });
      expect(unknown.statusCode).toBe(404);

      const bad = await app.inject({ method: 'POST', url: `${BASE}/${ok.id}/select`, payload: {} });
      expect(bad.statusCode).toBe(400);
    });

    async function selectFirst(quotation: Quotation) {
      return app.inject({
        method: 'POST',
        url: `${BASE}/${quotation.id}/select`,
        payload: { quoteId: quotation.quotes[0]!.id },
      });
    }

    it('returns 422 when the order was cancelled after being quoted', async () => {
      const orderId = createOrder();
      const quotation = (await quote(orderId)).json<Quotation>();
      orders.set(orderId, { ...orders.get(orderId)!, status: 'cancelled' });

      const response = await selectFirst(quotation);

      expect(response.statusCode).toBe(422);
      expect(ApiErrorResponseSchema.parse(response.json()).error.code).toBe('ORDER_NOT_QUOTABLE');
    });

    it('returns 422 for an expired quote and lists the quotation as expired', async () => {
      const quotation = (await quote(createOrder())).json<Quotation>();
      vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 25 * 60 * 60 * 1000 });

      const response = await selectFirst(quotation);

      expect(response.statusCode).toBe(422);
      expect(ApiErrorResponseSchema.parse(response.json()).error.code).toBe('QUOTE_EXPIRED');
      const list = async (status: string) =>
        ListQuotationsResponseSchema.parse(
          (await app.inject({ method: 'GET', url: `${BASE}?status=${status}` })).json(),
        );
      expect((await list('quoted')).total).toBe(0);
      expect((await list('expired')).items.map((q) => q.id)).toEqual([quotation.id]);
    });
  });
});
