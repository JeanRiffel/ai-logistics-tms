import {
  ApiErrorResponseSchema,
  IngestTrackingEventResponseSchema,
  TrackingTimelineSchema,
} from '@tms/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppInstance } from '../../../shared/http/types.js';
import { signTrackingRequest } from '../index.js';
import { buildTrackingApp, CARRIER_SECRET, signedEvent } from '../testing/build-tracking-app.js';
import { CARRIER_ID, FakeShipments, SHIPMENT_ID, T0 } from '../testing/tracking-fixtures.js';

const UNKNOWN = '6f1c1d4e-0000-4000-8000-0000000000ff';

describe('tracking HTTP API', () => {
  let app: AppInstance;
  let shipments: FakeShipments;

  beforeEach(async () => {
    shipments = new FakeShipments();
    app = await buildTrackingApp(shipments);
  });

  afterEach(async () => {
    await app.close();
  });

  const payload = (overrides = {}) => ({
    carrierId: CARRIER_ID,
    trackingCode: 'BR123456789',
    carrierStatus: 'In transit',
    occurredAt: new Date(T0.getTime() + 3_600_000).toISOString(),
    location: 'São Paulo/SP',
    rawReference: 'mock:evt-1',
    ...overrides,
  });
  const ingest = (overrides = {}) => app.inject(signedEvent(payload(overrides)));

  describe('POST /tracking/events', () => {
    it('records a new event with 201 and the contract shape', async () => {
      const response = await ingest();

      expect(response.statusCode).toBe(201);
      expect(IngestTrackingEventResponseSchema.parse(response.json())).toMatchObject({
        duplicate: false,
        statusApplied: true,
        event: { shipmentId: SHIPMENT_ID, normalizedStatus: 'in_transit', source: 'webhook' },
      });
    });

    it('answers a duplicate with 200 and duplicate: true', async () => {
      await ingest();
      const response = await ingest();

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ duplicate: true, statusApplied: false });
    });

    it('applies the status on a resend after the first attempt answered 500', async () => {
      vi.spyOn(shipments, 'advanceShipment').mockRejectedValueOnce(new Error('database down'));
      expect((await ingest()).statusCode).toBe(500);

      const response = await ingest();

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ duplicate: true, statusApplied: true });
      expect(shipments.advanced).toEqual([{ id: SHIPMENT_ID, to: 'in_transit' }]);
    });

    it('records a future-dated event without applying it and still follows later ones', async () => {
      const wrong = await ingest({ occurredAt: '2099-01-01T00:00:00.000Z' });
      expect(wrong.statusCode).toBe(201);
      expect(wrong.json()).toMatchObject({ duplicate: false, statusApplied: false });

      const real = await ingest();

      expect(real.json()).toMatchObject({ statusApplied: true });
      expect(shipments.advanced).toEqual([{ id: SHIPMENT_ID, to: 'in_transit' }]);
    });

    it('lets a progress report through when a later informational event was already recorded', async () => {
      await ingest({ carrierStatus: 'Aviso', occurredAt: '2026-12-01T18:00:00.000Z' });

      const response = await ingest();

      expect(response.json()).toMatchObject({ statusApplied: true });
      expect(shipments.advancedAt).toEqual([new Date('2026-12-01T11:00:00.000Z')]);
    });

    it('applies a delivery reported before the earlier steps, which stay history', async () => {
      const delivered = await ingest({
        carrierStatus: 'Entregue',
        occurredAt: '2026-12-01T15:00:00.000Z',
      });
      const late = await ingest();

      expect(delivered.json()).toMatchObject({ statusApplied: true });
      expect(late.json()).toMatchObject({ statusApplied: false });
      expect(shipments.advanced).toEqual([{ id: SHIPMENT_ID, to: 'delivered' }]);
    });

    it('keeps an unmatched event with a null shipment', async () => {
      const response = await ingest({ trackingCode: 'NOPE' });

      expect(response.statusCode).toBe(201);
      expect(response.json().event.shipmentId).toBeNull();
    });

    it('returns 400 for an invalid body', async () => {
      const response = await ingest({ occurredAt: 'yesterday', carrierStatus: '' });

      expect(response.statusCode).toBe(400);
      expect(ApiErrorResponseSchema.parse(response.json()).error.code).toBe('VALIDATION_FAILED');
    });
  });

  describe('carrier authentication', () => {
    const UNKNOWN_CARRIER = '6f1c1d4e-0000-4000-8000-0000000000fe';
    const stored = async () =>
      TrackingTimelineSchema.parse(
        (await app.inject({ url: `/shipments/${SHIPMENT_ID}/tracking` })).json(),
      ).events;
    const refusal = (response: { statusCode: number; json: () => unknown }) => ({
      status: response.statusCode,
      ...ApiErrorResponseSchema.parse(response.json()).error,
      requestId: undefined,
    });

    it('refuses an unsigned request and stores nothing', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/tracking/events',
        payload: payload(),
      });

      expect(refusal(response)).toMatchObject({ status: 401, code: 'CARRIER_SIGNATURE_INVALID' });
      expect(await stored()).toHaveLength(0);
    });

    it('answers a wrong secret and an unknown carrier the same way, storing nothing', async () => {
      const wrong = await app.inject(signedEvent(payload(), { secret: 'b2'.repeat(32) }));
      const unknown = await app.inject(signedEvent(payload({ carrierId: UNKNOWN_CARRIER })));

      expect(refusal(wrong)).toMatchObject({ status: 401, code: 'CARRIER_SIGNATURE_INVALID' });
      expect(refusal(unknown)).toEqual(refusal(wrong));
      expect(await stored()).toHaveLength(0);
    });

    it('refuses a body changed after it was signed', async () => {
      const request = signedEvent(payload());
      const response = await app.inject({
        ...request,
        payload: request.payload.replace('In transit', 'Delivered'),
      });

      expect(response.statusCode).toBe(401);
      expect(await stored()).toHaveLength(0);
    });

    it.each([
      ['older', -301],
      ['further ahead', 310],
    ])('refuses a timestamp %s than the five-minute window', async (_label, seconds) => {
      const rawBody = JSON.stringify(payload());
      const headers = signTrackingRequest(
        { carrierId: CARRIER_ID, secret: CARRIER_SECRET, rawBody },
        new Date(Date.now() + seconds * 1000),
      );

      const response = await app.inject({
        method: 'POST',
        url: '/tracking/events',
        headers,
        payload: rawBody,
      });

      expect(refusal(response)).toMatchObject({ status: 401, code: 'CARRIER_SIGNATURE_EXPIRED' });
      expect(await stored()).toHaveLength(0);
    });

    it('answers 403 when the body speaks for another carrier', async () => {
      const response = await app.inject(
        signedEvent(payload({ carrierId: UNKNOWN_CARRIER }), { carrierId: CARRIER_ID }),
      );

      expect(refusal(response)).toMatchObject({ status: 403, code: 'CARRIER_MISMATCH' });
    });

    it('ignores a source sent by the caller', async () => {
      const response = await ingest({ source: 'manual' });

      expect(response.json()).toMatchObject({ event: { source: 'webhook' } });
    });

    it('still refuses a signed body that is not JSON', async () => {
      const headers = signTrackingRequest({
        carrierId: CARRIER_ID,
        secret: CARRIER_SECRET,
        rawBody: '{',
      });

      const response = await app.inject({
        method: 'POST',
        url: '/tracking/events',
        headers,
        payload: '{',
      });

      expect(response.statusCode).toBe(400);
    });
  });

  describe('unmatched events', () => {
    beforeEach(async () => {
      await app.close();
      app = await buildTrackingApp(shipments, { unmatchedLimit: 2 });
    });

    it('answers 429 past the limit, but keeps accepting resends and known codes', async () => {
      const unknownCode = (n: number) => ingest({ trackingCode: `UNKNOWN-${n}` });
      expect((await unknownCode(1)).statusCode).toBe(201);
      expect((await unknownCode(2)).statusCode).toBe(201);

      const over = await unknownCode(3);

      expect(over.statusCode).toBe(429);
      expect(over.json()).toMatchObject({ error: { code: 'TRACKING_UNMATCHED_LIMIT' } });
      expect((await unknownCode(1)).statusCode).toBe(200);
      expect((await ingest()).statusCode).toBe(201);
    });
  });

  describe('GET /shipments/:shipmentId/tracking', () => {
    it('returns the timeline oldest first with the shipment status', async () => {
      await ingest({ carrierStatus: 'Out for delivery', occurredAt: '2026-12-01T15:00:00.000Z' });
      await ingest({ carrierStatus: 'In transit', occurredAt: '2026-12-01T11:00:00.000Z' });

      const response = await app.inject({ url: `/shipments/${SHIPMENT_ID}/tracking` });

      expect(response.statusCode).toBe(200);
      const body = TrackingTimelineSchema.parse(response.json());
      expect(body.shipmentId).toBe(SHIPMENT_ID);
      expect(body.trackingCode).toBe('BR123456789');
      expect(body.events.map((e) => e.normalizedStatus)).toEqual([
        'in_transit',
        'out_for_delivery',
      ]);
    });

    it('returns 404 for an unknown shipment', async () => {
      expect((await app.inject({ url: `/shipments/${UNKNOWN}/tracking` })).statusCode).toBe(404);
    });

    it('returns 400 for a malformed id', async () => {
      expect((await app.inject({ url: '/shipments/not-a-uuid/tracking' })).statusCode).toBe(400);
    });
  });
});
