import {
  ApiErrorResponseSchema,
  ListOrdersResponseSchema,
  OrderSchema,
  OrdersSummarySchema,
} from '@tms/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppInstance } from '../../../shared/http/types.js';
import { buildSignedInTestApp } from '../../../testing/build-test-app.js';
import { runImmediately } from '../../../testing/immediate-transaction.js';
import type { ShipmentRepository } from '../../shipments/index.js';
import { createOrdersApi } from '../index.js';
import { Order } from '../domain/order.js';
import { InMemoryOrderRepository } from '../testing/in-memory-order-repository.js';
import { receiveInput, unmeasuredItem } from '../testing/order-fixtures.js';
import { CALLER } from '../../../testing/callers.js';

const BASE = '/api/v1/orders';

const payload = {
  source: 'manual',
  externalReference: 'PED-1',
  recipient: { name: 'Maria Silva', document: '12345678901' },
  deliveryAddress: {
    street: 'Av. Paulista',
    number: '1000',
    district: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
    cep: '01310100',
  },
  items: [
    {
      sku: 'SKU-1',
      description: 'Mouse',
      quantity: 2,
      unitValueCents: 5000,
      weightGrams: 300,
      lengthMm: 200,
      widthMm: 100,
      heightMm: 50,
    },
  ],
  declaredValueCents: 10000,
};

describe('orders HTTP API', () => {
  let app: AppInstance;
  let repository: InMemoryOrderRepository;
  let findOpenShipment: ReturnType<typeof vi.fn<ShipmentRepository['findActiveByOrderId']>>;

  beforeEach(async () => {
    repository = new InMemoryOrderRepository();
    // Cancelling asks Shipments for an open shipment; none here. The cancellation of a real one is
    // covered against PostgreSQL in shipments/order-shipment-consistency.integration.test.ts.
    findOpenShipment = vi.fn<ShipmentRepository['findActiveByOrderId']>().mockResolvedValue(null);
    app = await buildSignedInTestApp(
      undefined,
      {},
      {
        orders: repository,
        shipments: { findActiveByOrderId: findOpenShipment } as unknown as ShipmentRepository,
        runInTransaction: runImmediately,
      },
    );
  });

  afterEach(async () => {
    await app.close();
  });

  const create = (body: Record<string, unknown> = {}) =>
    app.inject({ method: 'POST', url: BASE, payload: { ...payload, ...body } });

  describe('POST /api/v1/orders', () => {
    it('creates a ready_to_ship order and returns 201 with the contract shape', async () => {
      const response = await create();

      expect(response.statusCode).toBe(201);
      expect(OrderSchema.parse(response.json())).toMatchObject({
        status: 'ready_to_ship',
        externalReference: 'PED-1',
        recipient: { name: 'Maria Silva', email: null, phone: null },
        deliveryAddress: { complement: null, cep: '01310100' },
        declaredValueCents: 10000,
      });
    });

    it('creates a pending_data order when items have no measures', async () => {
      const {
        weightGrams: _w,
        lengthMm: _l,
        widthMm: _wi,
        heightMm: _h,
        ...bare
      } = payload.items[0]!;
      const response = await create({ items: [bare] });

      expect(response.statusCode).toBe(201);
      expect(response.json()).toMatchObject({ status: 'pending_data' });
    });

    it.each([
      ['missing source', { source: undefined }, 'body.source'],
      ['empty items', { items: [] }, 'body.items'],
      [
        'bad CEP',
        { deliveryAddress: { ...payload.deliveryAddress, cep: '01310-100' } },
        'body.deliveryAddress.cep',
      ],
      [
        'unknown UF',
        { deliveryAddress: { ...payload.deliveryAddress, state: 'XX' } },
        'body.deliveryAddress.state',
      ],
      ['negative declared value', { declaredValueCents: -5 }, 'body.declaredValueCents'],
      ['bad document', { recipient: { name: 'A', document: '123' } }, 'body.recipient.document'],
    ])('returns 400 for %s', async (_label, body, path) => {
      const response = await create(body);

      expect(response.statusCode).toBe(400);
      const error = ApiErrorResponseSchema.parse(response.json()).error;
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.details).toEqual([expect.objectContaining({ path })]);
    });

    it('returns 400 when only part of the measures is sent', async () => {
      const { heightMm: _h, ...partial } = payload.items[0]!;
      const response = await create({ items: [partial] });

      expect(response.statusCode).toBe(400);
    });

    it('returns 409 ORDER_ALREADY_EXISTS for a repeated source and reference', async () => {
      await create();
      const response = await create();

      expect(response.statusCode).toBe(409);
      expect(ApiErrorResponseSchema.parse(response.json()).error.code).toBe('ORDER_ALREADY_EXISTS');
    });
  });

  describe('GET /api/v1/orders', () => {
    it('lists orders with pagination and status filter', async () => {
      await create();
      await create({ externalReference: 'PED-2' });
      const cancelled = (await create({ externalReference: 'PED-3' })).json<{ id: string }>();
      await app.inject({ method: 'POST', url: `${BASE}/${cancelled.id}/cancel`, payload: {} });

      const page = ListOrdersResponseSchema.parse(
        (await app.inject({ method: 'GET', url: `${BASE}?limit=2` })).json(),
      );
      expect(page).toMatchObject({ total: 3, limit: 2, offset: 0 });
      expect(page.items).toHaveLength(2);

      const filtered = ListOrdersResponseSchema.parse(
        (await app.inject({ method: 'GET', url: `${BASE}?status=cancelled` })).json(),
      );
      expect(filtered.items.map((o) => o.id)).toEqual([cancelled.id]);
    });

    it.each(['status=unknown', 'limit=0', 'limit=101', 'offset=-1'])(
      'returns 400 for %s',
      async (query) => {
        const response = await app.inject({ method: 'GET', url: `${BASE}?${query}` });
        expect(response.statusCode).toBe(400);
      },
    );
  });

  describe('GET /api/v1/orders/:id', () => {
    it('returns the order', async () => {
      const { id } = (await create()).json<{ id: string }>();
      const response = await app.inject({ method: 'GET', url: `${BASE}/${id}` });

      expect(response.statusCode).toBe(200);
      expect(OrderSchema.parse(response.json()).id).toBe(id);
    });

    it('returns 404 for an unknown id and 400 for a malformed one', async () => {
      const unknown = await app.inject({
        method: 'GET',
        url: `${BASE}/6f1c1d4e-0000-4000-8000-0000000000ff`,
      });
      expect(unknown.statusCode).toBe(404);
      expect(ApiErrorResponseSchema.parse(unknown.json()).error.code).toBe('NOT_FOUND');

      expect((await app.inject({ method: 'GET', url: `${BASE}/not-a-uuid` })).statusCode).toBe(400);
    });
  });

  describe('POST /api/v1/orders/:id/cancel', () => {
    it('cancels an order', async () => {
      const { id } = (await create()).json<{ id: string }>();
      const response = await app.inject({
        method: 'POST',
        url: `${BASE}/${id}/cancel`,
        payload: {},
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ id, status: 'cancelled' });
      expect(findOpenShipment).toHaveBeenCalledWith(id, expect.anything());
    });

    it('returns 500 when the open shipment cannot be handled', async () => {
      const { id } = (await create()).json<{ id: string }>();
      findOpenShipment.mockRejectedValueOnce(new Error('shipments down'));

      const response = await app.inject({
        method: 'POST',
        url: `${BASE}/${id}/cancel`,
        payload: {},
      });

      expect(response.statusCode).toBe(500);
    });

    it('returns 409 ORDER_NOT_CANCELLABLE when cancelled twice or after shipping', async () => {
      const { id } = (await create()).json<{ id: string }>();
      await app.inject({ method: 'POST', url: `${BASE}/${id}/cancel`, payload: {} });
      const again = await app.inject({ method: 'POST', url: `${BASE}/${id}/cancel`, payload: {} });
      expect(again.statusCode).toBe(409);
      expect(ApiErrorResponseSchema.parse(again.json()).error.code).toBe('ORDER_NOT_CANCELLABLE');

      const shipped = (await create({ externalReference: 'PED-9' })).json<{ id: string }>();
      await createOrdersApi({ db: {} as never, repository }).markShipped(CALLER, shipped.id);
      const late = await app.inject({
        method: 'POST',
        url: `${BASE}/${shipped.id}/cancel`,
        payload: {},
      });
      expect(late.statusCode).toBe(409);
    });

    it('requires an empty JSON body', async () => {
      const { id } = (await create()).json<{ id: string }>();

      const bodyless = await app.inject({ method: 'POST', url: `${BASE}/${id}/cancel` });
      expect(bodyless.statusCode).toBe(415);
      const extra = await app.inject({
        method: 'POST',
        url: `${BASE}/${id}/cancel`,
        payload: { reason: 'x' },
      });
      expect(extra.statusCode).toBe(400);
      expect(ApiErrorResponseSchema.parse(extra.json()).error.code).toBe('VALIDATION_FAILED');

      const order = await app.inject({ method: 'GET', url: `${BASE}/${id}` });
      expect(order.json()).toMatchObject({ status: 'ready_to_ship' });
    });

    it('returns 404 for an unknown order', async () => {
      const response = await app.inject({
        method: 'POST',
        url: `${BASE}/6f1c1d4e-0000-4000-8000-0000000000ff/cancel`,
        payload: {},
      });
      expect(response.statusCode).toBe(404);
    });
  });

  describe('public module API', () => {
    it('findOrder returns a summary copy or null', async () => {
      const { id } = (await create()).json<{ id: string }>();
      const api = createOrdersApi({ db: {} as never, repository });

      expect(await api.findOrder(CALLER, id)).toMatchObject({
        id,
        status: 'ready_to_ship',
        deliveryAddress: { cep: '01310100' },
        declaredValueCents: 10000,
      });
      expect(await api.findOrder(CALLER, '6f1c1d4e-0000-4000-8000-0000000000ff')).toBeNull();
    });

    it('markShipped enforces the ready_to_ship rule', async () => {
      const { id } = (await create()).json<{ id: string }>();
      const api = createOrdersApi({ db: {} as never, repository });

      await api.markShipped(CALLER, id);
      expect((await api.findOrder(CALLER, id))?.status).toBe('shipped');
      await expect(api.markShipped(CALLER, id)).rejects.toMatchObject({
        code: 'ORDER_NOT_READY_TO_SHIP',
      });
    });
  });
  describe('GET /orders/summary', () => {
    // A day in São Paulo (UTC-3), sent with its offset; echoed back in UTC.
    const DAY = 'from=2026-12-16T00:00:00-03:00&to=2026-12-17T00:00:00-03:00';
    const receivedAt = (iso: string, n: number, overrides = {}) =>
      repository.add(
        Order.receive(
          receiveInput({
            id: `6f1c1d4e-0000-4000-8000-${String(n).padStart(12, '0')}`,
            externalReference: `PED-${n}`,
            now: new Date(iso),
            ...overrides,
          }),
        ),
      );

    it('counts every status, zero included, and the orders received in [from, to)', async () => {
      await receivedAt('2026-12-16T02:59:59.999Z', 1); // 23:59:59.999 the day before
      await receivedAt('2026-12-16T03:00:00.000Z', 2); // midnight: first instant of the day
      await receivedAt('2026-12-17T02:59:59.999Z', 3, { items: [{ ...unmeasuredItem }] });
      await receivedAt('2026-12-17T03:00:00.000Z', 4); // midnight: first instant of the next day

      const response = await app.inject({ url: `${BASE}/summary?${DAY}` });

      expect(response.statusCode).toBe(200);
      expect(OrdersSummarySchema.parse(response.json())).toEqual({
        byStatus: { received: 0, pending_data: 1, ready_to_ship: 3, shipped: 0, cancelled: 0 },
        received: {
          period: { from: '2026-12-16T03:00:00.000Z', to: '2026-12-17T03:00:00.000Z' },
          count: 2,
        },
      });
    });

    it('answers zeros when there are no orders', async () => {
      const response = await app.inject({ url: `${BASE}/summary?${DAY}` });

      expect(response.json()).toMatchObject({
        byStatus: { received: 0, pending_data: 0, ready_to_ship: 0, shipped: 0, cancelled: 0 },
        received: { count: 0 },
      });
    });

    it.each([
      ['no period', '', 'querystring.from'],
      [
        'a period that ends before it starts',
        'from=2026-12-17T00:00:00Z&to=2026-12-16T00:00:00Z',
        'querystring.to',
      ],
      ['an empty period', 'from=2026-12-16T00:00:00Z&to=2026-12-16T00:00:00Z', 'querystring.to'],
      [
        'an instant without offset',
        'from=2026-12-16T00:00:00&to=2026-12-17T00:00:00Z',
        'querystring.from',
      ],
      [
        'a year outside 2000–2099',
        'from=1999-12-31T00:00:00Z&to=2026-12-17T00:00:00Z',
        'querystring.from',
      ],
    ])('returns 400 for %s', async (_case, query, path) => {
      const response = await app.inject({ url: `${BASE}/summary?${query}` });

      expect(response.statusCode).toBe(400);
      const { error } = ApiErrorResponseSchema.parse(response.json());
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.details?.map((detail) => detail.path)).toContain(path);
    });
  });
});
