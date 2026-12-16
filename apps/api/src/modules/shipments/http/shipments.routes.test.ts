import {
  ApiErrorResponseSchema,
  ListShipmentsResponseSchema,
  ShipmentSchema,
  ShipmentsSummarySchema,
  type Shipment,
} from '@tms/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppInstance } from '../../../shared/http/types.js';
import { Shipment as ShipmentEntity } from '../domain/shipment.js';
import { buildShipmentsApp, type ShipmentsFakes } from '../testing/build-shipments-app.js';
import { InMemoryShipmentRepository } from '../testing/in-memory-shipment-repository.js';
import {
  carrierSummary,
  CARRIER_ID,
  ORDER_ID,
  orderSummary,
  QUOTATION_ID,
  quotationSummary,
  shipmentInput,
} from '../testing/shipment-fixtures.js';

const BASE = '/shipments';
const UNKNOWN = '6f1c1d4e-0000-4000-8000-0000000000ff';

describe('shipments HTTP API', () => {
  let app: AppInstance;
  let fakes: ShipmentsFakes;

  beforeEach(async () => {
    fakes = {
      orders: new Map([[ORDER_ID, orderSummary()]]),
      carriers: new Map([[CARRIER_ID, carrierSummary()]]),
      quotations: new Map([
        [
          QUOTATION_ID,
          quotationSummary({
            selectedQuote: {
              ...quotationSummary().selectedQuote!,
              validUntil: new Date(Date.now() + 3_600_000),
            },
          }),
        ],
      ]),
      shippedOrders: [],
    };
    app = await buildShipmentsApp(fakes);
  });

  afterEach(async () => {
    await app.close();
  });

  const create = (quotationId: string = QUOTATION_ID) =>
    app.inject({ method: 'POST', url: BASE, payload: { quotationId } });
  const createOk = async () => (await create()).json<Shipment>();

  describe('POST /shipments', () => {
    it('creates a shipment with the contract shape and the quote data', async () => {
      const response = await create();

      expect(response.statusCode).toBe(201);
      expect(ShipmentSchema.parse(response.json())).toMatchObject({
        status: 'created',
        orderId: ORDER_ID,
        carrier: { id: CARRIER_ID, name: 'Rapido', serviceCode: 'standard' },
        agreedPriceCents: 2500,
        trackingCode: null,
        dispatchedAt: null,
        destination: { recipientName: 'Maria Silva', cep: '01310100' },
      });
    });

    it('returns 409 SHIPMENT_ALREADY_ACTIVE for a second active shipment of the order', async () => {
      await create();
      const response = await create();

      expect(response.statusCode).toBe(409);
      expect(ApiErrorResponseSchema.parse(response.json()).error.code).toBe(
        'SHIPMENT_ALREADY_ACTIVE',
      );
    });

    it('returns 404 for an unknown quotation and 400 for a bad body', async () => {
      expect((await create(UNKNOWN)).statusCode).toBe(404);
      const bad = await app.inject({ method: 'POST', url: BASE, payload: { quotationId: 'x' } });
      expect(bad.statusCode).toBe(400);
      expect(ApiErrorResponseSchema.parse(bad.json()).error.details).toEqual([
        expect.objectContaining({ path: 'body.quotationId' }),
      ]);
    });

    it.each([
      [
        'an unselected quotation',
        () =>
          fakes.quotations.set(
            QUOTATION_ID,
            quotationSummary({ status: 'quoted', selectedQuote: null }),
          ),
        'QUOTATION_NOT_SELECTED',
      ],
      [
        'an order not ready',
        () => fakes.orders.set(ORDER_ID, orderSummary({ status: 'cancelled' })),
        'ORDER_NOT_SHIPPABLE',
      ],
    ])('returns 422 for %s', async (_label, arrange, code) => {
      arrange();
      const response = await create();

      expect(response.statusCode).toBe(422);
      expect(ApiErrorResponseSchema.parse(response.json()).error.code).toBe(code);
    });

    it('returns 422 QUOTE_EXPIRED for a selected quote past its validity', async () => {
      const base = quotationSummary();
      fakes.quotations.set(QUOTATION_ID, {
        ...base,
        selectedQuote: { ...base.selectedQuote!, validUntil: new Date(0) },
      });

      const response = await create();
      expect(response.statusCode).toBe(422);
      expect(ApiErrorResponseSchema.parse(response.json()).error.code).toBe('QUOTE_EXPIRED');
    });
  });

  describe('GET /shipments', () => {
    it('lists with filters and pagination', async () => {
      const { id } = await createOk();
      await app.inject({ method: 'POST', url: `${BASE}/${id}/cancel`, payload: {} });
      await create();

      const all = ListShipmentsResponseSchema.parse(
        (await app.inject({ method: 'GET', url: BASE })).json(),
      );
      expect(all).toMatchObject({ total: 2, limit: 50, offset: 0 });
      const cancelled = ListShipmentsResponseSchema.parse(
        (await app.inject({ method: 'GET', url: `${BASE}?status=cancelled` })).json(),
      );
      expect(cancelled.items.map((s) => s.id)).toEqual([id]);
      const byOrder = ListShipmentsResponseSchema.parse(
        (await app.inject({ method: 'GET', url: `${BASE}?orderId=${ORDER_ID}&limit=1` })).json(),
      );
      expect([byOrder.total, byOrder.items.length]).toEqual([2, 1]);
    });

    it.each(['status=bogus', 'orderId=x', 'limit=0', 'offset=-1'])(
      'returns 400 for %s',
      async (query) => {
        expect((await app.inject({ method: 'GET', url: `${BASE}?${query}` })).statusCode).toBe(400);
      },
    );
  });

  describe('GET /shipments/:id', () => {
    it('returns the shipment, 404 when unknown and 400 when malformed', async () => {
      const { id } = await createOk();

      const found = await app.inject({ method: 'GET', url: `${BASE}/${id}` });
      expect(found.statusCode).toBe(200);
      expect(ShipmentSchema.parse(found.json()).id).toBe(id);
      expect((await app.inject({ method: 'GET', url: `${BASE}/${UNKNOWN}` })).statusCode).toBe(404);
      expect((await app.inject({ method: 'GET', url: `${BASE}/nope` })).statusCode).toBe(400);
    });
  });

  describe('POST /shipments/:id/dispatch', () => {
    it('dispatches with a tracking code and tells Orders', async () => {
      const { id } = await createOk();
      const response = await app.inject({
        method: 'POST',
        url: `${BASE}/${id}/dispatch`,
        payload: { trackingCode: ' BR123 ' },
      });

      expect(response.statusCode).toBe(200);
      expect(ShipmentSchema.parse(response.json())).toMatchObject({
        status: 'dispatched',
        trackingCode: 'BR123',
      });
      expect(response.json<Shipment>().dispatchedAt).not.toBeNull();
      expect(fakes.shippedOrders).toEqual([ORDER_ID]);
    });

    it.each([{}, { trackingCode: '' }, { trackingCode: '   ' }])(
      'returns 400 for body %j',
      async (payload) => {
        const { id } = await createOk();
        const response = await app.inject({
          method: 'POST',
          url: `${BASE}/${id}/dispatch`,
          payload,
        });
        expect(response.statusCode).toBe(400);
      },
    );

    it('returns 422 when dispatching twice and 404 when unknown', async () => {
      const { id } = await createOk();
      const dispatch = (target: string, trackingCode: string) =>
        app.inject({
          method: 'POST',
          url: `${BASE}/${target}/dispatch`,
          payload: { trackingCode },
        });
      await dispatch(id, 'BR123');

      const again = await dispatch(id, 'BR456');
      expect(again.statusCode).toBe(422);
      expect(ApiErrorResponseSchema.parse(again.json()).error.code).toBe(
        'SHIPMENT_INVALID_TRANSITION',
      );
      expect((await dispatch(UNKNOWN, 'X')).statusCode).toBe(404);
    });

    it('returns 422 ORDER_NOT_SHIPPABLE when the order was cancelled meanwhile', async () => {
      const { id } = await createOk();
      fakes.orders.set(ORDER_ID, orderSummary({ status: 'cancelled' }));

      const response = await app.inject({
        method: 'POST',
        url: `${BASE}/${id}/dispatch`,
        payload: { trackingCode: 'BR123' },
      });

      expect(response.statusCode).toBe(422);
      expect(ApiErrorResponseSchema.parse(response.json()).error.code).toBe('ORDER_NOT_SHIPPABLE');
      const after = await app.inject({ method: 'GET', url: `${BASE}/${id}` });
      expect(after.json<Shipment>()).toMatchObject({ status: 'created', trackingCode: null });
      expect(fakes.shippedOrders).toEqual([]);
    });

    it('returns 409 TRACKING_CODE_ALREADY_USED when the carrier already has that code', async () => {
      const dispatch = (target: string) =>
        app.inject({
          method: 'POST',
          url: `${BASE}/${target}/dispatch`,
          payload: { trackingCode: 'BR123' },
        });
      const first = await createOk();
      await dispatch(first.id);

      const otherOrder = '6f1c1d4e-0000-4000-8000-0000000000a8';
      const otherQuotation = '6f1c1d4e-0000-4000-8000-0000000000b8';
      fakes.orders.set(otherOrder, orderSummary({ id: otherOrder }));
      fakes.quotations.set(otherQuotation, {
        ...quotationSummary({ id: otherQuotation, orderId: otherOrder }),
        selectedQuote: {
          ...quotationSummary().selectedQuote!,
          validUntil: new Date(Date.now() + 3_600_000),
        },
      });
      const second = (await create(otherQuotation)).json<Shipment>();

      const response = await dispatch(second.id);
      expect(response.statusCode).toBe(409);
      expect(ApiErrorResponseSchema.parse(response.json()).error.code).toBe(
        'TRACKING_CODE_ALREADY_USED',
      );
      expect(fakes.shippedOrders).toEqual([ORDER_ID]);
    });
  });

  describe('POST /shipments/:id/cancel', () => {
    it('cancels a created shipment but not a dispatched one', async () => {
      const { id } = await createOk();
      const cancelled = await app.inject({
        method: 'POST',
        url: `${BASE}/${id}/cancel`,
        payload: {},
      });
      expect(cancelled.statusCode).toBe(200);
      expect(cancelled.json()).toMatchObject({ status: 'cancelled' });

      const next = await createOk();
      await app.inject({
        method: 'POST',
        url: `${BASE}/${next.id}/dispatch`,
        payload: { trackingCode: 'BR1' },
      });
      const refused = await app.inject({
        method: 'POST',
        url: `${BASE}/${next.id}/cancel`,
        payload: {},
      });
      expect(refused.statusCode).toBe(422);
      expect(ApiErrorResponseSchema.parse(refused.json()).error.code).toBe(
        'SHIPMENT_INVALID_TRANSITION',
      );
    });

    it('requires an empty JSON body', async () => {
      const { id } = await createOk();

      // This module-only app has no app-level hooks: the route's own body schema refuses it (the
      // full app answers 415 first, see shared/http/require-json-content-type.test.ts).
      const bodyless = await app.inject({ method: 'POST', url: `${BASE}/${id}/cancel` });
      expect(bodyless.statusCode).toBe(400);
      const extra = await app.inject({
        method: 'POST',
        url: `${BASE}/${id}/cancel`,
        payload: { reason: 'x' },
      });
      expect(extra.statusCode).toBe(400);

      const shipment = await app.inject({ method: 'GET', url: `${BASE}/${id}` });
      expect(shipment.json()).toMatchObject({ status: 'created' });
    });

    it('returns 404 for an unknown shipment', async () => {
      expect(
        (await app.inject({ method: 'POST', url: `${BASE}/${UNKNOWN}/cancel`, payload: {} }))
          .statusCode,
      ).toBe(404);
    });
  });

  it('answers 409 CONCURRENT_MODIFICATION to a change decided on stale data', async () => {
    const { id } = await createOk();
    let cancelled = 0;
    // The cancel lands after dispatch has read the shipment and before it saves.
    fakes.duringFindOrder = async () => {
      cancelled = (await app.inject({ method: 'POST', url: `${BASE}/${id}/cancel`, payload: {} }))
        .statusCode;
    };

    const dispatch = await app.inject({
      method: 'POST',
      url: `${BASE}/${id}/dispatch`,
      payload: { trackingCode: 'BR123' },
    });

    expect(cancelled).toBe(200);
    expect(dispatch.statusCode).toBe(409);
    expect(ApiErrorResponseSchema.parse(dispatch.json()).error.code).toBe(
      'CONCURRENT_MODIFICATION',
    );
    const stored = await app.inject({ method: 'GET', url: `${BASE}/${id}` });
    expect(stored.json()).toMatchObject({ status: 'cancelled', trackingCode: null });
    expect(stored.json()).not.toHaveProperty('version');
    expect(fakes.shippedOrders).toEqual([]);
  });
  describe('GET /shipments/summary', () => {
    const SEVEN_DAYS = 'from=2026-12-10T00:00:00-03:00&to=2026-12-17T00:00:00-03:00';
    let repository: InMemoryShipmentRepository;

    beforeEach(async () => {
      await app.close();
      repository = new InMemoryShipmentRepository();
      app = await buildShipmentsApp(fakes, repository);
    });

    /** A shipment of its own order, created and dispatched on 2026-12-01, then delivered or not. */
    async function shipment(n: number, deliveredAt?: string, promisedBy = '2026-12-12T12:00:00Z') {
      const id = `6f1c1d4e-0000-4000-8000-${String(n).padStart(12, '0')}`;
      const entity = ShipmentEntity.create(
        shipmentInput({
          id,
          orderId: id.replace('8000', '9000'),
          promisedBy: new Date(promisedBy),
        }),
      );
      entity.dispatch(`BR${n}`, new Date('2026-12-01T12:00:00Z'));
      if (deliveredAt) entity.advance('delivered', new Date(deliveredAt), new Date(deliveredAt));
      await repository.add(entity);
    }

    it('counts every status and the deliveries in [from, to), on time or not', async () => {
      await shipment(1, '2026-12-10T02:59:59.999Z'); // just before the period
      await shipment(2, '2026-12-10T03:00:00.000Z'); // first instant: on time
      await shipment(3, '2026-12-12T12:00:00.000Z'); // exactly at promisedBy: on time
      await shipment(4, '2026-12-12T12:00:00.001Z'); // one millisecond late
      await shipment(5, '2026-12-17T03:00:00.000Z'); // first instant after the period
      await shipment(6); // dispatched, not delivered

      const response = await app.inject({ url: `${BASE}/summary?${SEVEN_DAYS}` });

      expect(response.statusCode).toBe(200);
      expect(ShipmentsSummarySchema.parse(response.json())).toEqual({
        byStatus: {
          created: 0,
          dispatched: 1,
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
          count: 3,
          onTime: 2,
        },
      });
    });

    it('answers zeros when there are no shipments', async () => {
      const response = await app.inject({ url: `${BASE}/summary?${SEVEN_DAYS}` });

      expect(response.json()).toMatchObject({
        byStatus: { created: 0, delivered: 0 },
        delivered: { count: 0, onTime: 0 },
      });
    });

    it('returns 400 for a missing or reversed period', async () => {
      const missing = await app.inject({ url: `${BASE}/summary?from=2026-12-10T00:00:00Z` });
      const reversed = await app.inject({
        url: `${BASE}/summary?from=2026-12-17T00:00:00Z&to=2026-12-10T00:00:00Z`,
      });

      for (const response of [missing, reversed]) {
        expect(response.statusCode).toBe(400);
        expect(ApiErrorResponseSchema.parse(response.json()).error.details?.[0]?.path).toBe(
          'querystring.to',
        );
      }
    });
  });
});
