import { beforeEach, describe, expect, it } from 'vitest';
import { NotFoundError } from '../../../shared/errors/application-error.js';
import { InMemoryTrackingEventRepository } from '../testing/in-memory-tracking-event-repository.js';
import {
  CARRIER_ID,
  carrierSummary,
  eventInput,
  FakeShipments,
  HOUR,
  SHIPMENT_ID,
  shipmentSummary,
  T0,
} from '../testing/tracking-fixtures.js';
import { makeTrackingUseCases, type TrackingUseCases } from './tracking-use-cases.js';

describe('tracking use cases', () => {
  let shipments: FakeShipments;
  let useCases: TrackingUseCases;
  let seq: number;

  beforeEach(() => {
    shipments = new FakeShipments();
    seq = 0;
    useCases = makeTrackingUseCases({
      events: new InMemoryTrackingEventRepository(),
      shipments,
      carriers: {
        findCarrier: (id) => Promise.resolve(id === CARRIER_ID ? carrierSummary() : null),
      },
      newId: () => `6f1c1d4e-0000-4000-8000-${String(++seq).padStart(12, '0')}`,
      now: () => new Date(T0.getTime() + seq * 1000),
    });
  });

  const at = (hours: number) => new Date(T0.getTime() + hours * HOUR);

  describe('ingestTrackingEvent', () => {
    it('records the event on the shipment and moves it forward', async () => {
      const result = await useCases.ingestTrackingEvent(eventInput());

      expect(result).toMatchObject({ duplicate: false, statusApplied: true });
      expect(result.event.shipmentId).toBe(SHIPMENT_ID);
      expect(shipments.advanced).toEqual([{ id: SHIPMENT_ID, to: 'in_transit' }]);
    });

    it('is idempotent: the same report is stored once and changes nothing again', async () => {
      const first = await useCases.ingestTrackingEvent(eventInput());
      const again = await useCases.ingestTrackingEvent(eventInput({ rawReference: 'mock:other' }));

      expect(again).toMatchObject({ duplicate: true, statusApplied: false });
      expect(again.event.id).toBe(first.event.id);
      const { events } = await useCases.getShipmentTimeline(SHIPMENT_ID);
      expect(events).toHaveLength(1);
      expect(shipments.advanced).toHaveLength(1);
    });

    it('records an event that maps to no progress without touching the shipment', async () => {
      const result = await useCases.ingestTrackingEvent(
        eventInput({ carrierStatus: 'Objeto postado' }),
      );

      expect(result).toMatchObject({ duplicate: false, statusApplied: false });
      expect(shipments.advanced).toEqual([]);
    });

    it('stores unknown wording as unknown and does not move the shipment', async () => {
      const result = await useCases.ingestTrackingEvent(eventInput({ carrierStatus: 'Algo novo' }));

      expect(result.event.normalizedStatus).toBe('unknown');
      expect(result.statusApplied).toBe(false);
    });

    it('keeps an event for an unknown tracking code as unmatched', async () => {
      const result = await useCases.ingestTrackingEvent(eventInput({ trackingCode: 'NOPE' }));

      expect(result.event.shipmentId).toBeNull();
      expect(result.statusApplied).toBe(false);
      expect(shipments.advanced).toEqual([]);
    });

    it('rejects an unknown carrier', async () => {
      await expect(
        useCases.ingestTrackingEvent(
          eventInput({ carrierId: '6f1c1d4e-0000-4000-8000-0000000000ff' }),
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('keeps an out-of-order event in the timeline without moving the status back', async () => {
      await useCases.ingestTrackingEvent(
        eventInput({ carrierStatus: 'In transit', occurredAt: at(1) }),
      );
      await useCases.ingestTrackingEvent(
        eventInput({ carrierStatus: 'Out for delivery', occurredAt: at(3) }),
      );
      // Arrives last but happened between the two.
      const late = await useCases.ingestTrackingEvent(
        eventInput({ carrierStatus: 'Arrived at hub', occurredAt: at(2) }),
      );

      expect(late.statusApplied).toBe(false);
      const { events } = await useCases.getShipmentTimeline(SHIPMENT_ID);
      expect(events.map((e) => e.snapshot().carrierStatus)).toEqual([
        'In transit',
        'Arrived at hub',
        'Out for delivery',
      ]);
      expect(shipments.advanced.map((a) => a.to)).toEqual(['in_transit', 'out_for_delivery']);
    });

    it('stores an event the shipment cannot follow and reports the status as not applied', async () => {
      // dispatched cannot jump straight to delivered.
      const result = await useCases.ingestTrackingEvent(eventInput({ carrierStatus: 'Entregue' }));

      expect(result).toMatchObject({ duplicate: false, statusApplied: false });
      expect((await useCases.getShipmentTimeline(SHIPMENT_ID)).events).toHaveLength(1);
    });

    it('does not re-apply a status the shipment already has', async () => {
      shipments = new FakeShipments([shipmentSummary({ status: 'in_transit' })]);
      useCases = makeTrackingUseCases({
        events: new InMemoryTrackingEventRepository(),
        shipments,
        carriers: { findCarrier: () => Promise.resolve(carrierSummary()) },
        newId: () => crypto.randomUUID(),
        now: () => T0,
      });

      const result = await useCases.ingestTrackingEvent(eventInput());

      expect(result.statusApplied).toBe(false);
      expect(shipments.advanced).toEqual([]);
    });
  });

  describe('getShipmentTimeline', () => {
    it('returns the shipment and its events oldest first', async () => {
      await useCases.ingestTrackingEvent(
        eventInput({ carrierStatus: 'Out for delivery', occurredAt: at(3) }),
      );
      await useCases.ingestTrackingEvent(
        eventInput({ carrierStatus: 'In transit', occurredAt: at(1) }),
      );

      const { shipment, events } = await useCases.getShipmentTimeline(SHIPMENT_ID);

      expect(shipment.id).toBe(SHIPMENT_ID);
      expect(events.map((e) => e.normalizedStatus)).toEqual(['in_transit', 'out_for_delivery']);
    });

    it('fails for an unknown shipment', async () => {
      await expect(
        useCases.getShipmentTimeline('6f1c1d4e-0000-4000-8000-0000000000ff'),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });
});
