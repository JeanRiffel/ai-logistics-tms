import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BusinessRuleViolationError,
  NotFoundError,
} from '../../../shared/errors/application-error.js';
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
import { CALLER } from '../../../testing/callers.js';

describe('tracking use cases', () => {
  let shipments: FakeShipments;
  let useCases: TrackingUseCases;
  let seq: number;

  beforeEach(() => {
    shipments = new FakeShipments();
    seq = 0;
    useCases = makeTrackingUseCases({
      unmatchedLimit: 1000,
      unmatchedRetentionDays: 30,
      events: new InMemoryTrackingEventRepository(),
      shipments,
      carriers: {
        findCarrier: (_caller, id) => Promise.resolve(id === CARRIER_ID ? carrierSummary() : null),
      },
      newId: () => `6f1c1d4e-0000-4000-8000-${String(++seq).padStart(12, '0')}`,
      // Events are received the day after the instants they report.
      now: () => new Date(T0.getTime() + 24 * HOUR + seq * 1000),
    });
  });

  const at = (hours: number) => new Date(T0.getTime() + hours * HOUR);

  describe('ingestTrackingEvent', () => {
    it('records the event on the shipment and moves it forward', async () => {
      const result = await useCases.ingestTrackingEvent(CALLER, eventInput());

      expect(result).toMatchObject({ duplicate: false, statusApplied: true });
      expect(result.event.shipmentId).toBe(SHIPMENT_ID);
      expect(shipments.advanced).toEqual([{ id: SHIPMENT_ID, to: 'in_transit' }]);
    });

    it('is idempotent: the same report is stored once and changes nothing again', async () => {
      const first = await useCases.ingestTrackingEvent(CALLER, eventInput());
      const again = await useCases.ingestTrackingEvent(
        CALLER,
        eventInput({ rawReference: 'mock:other' }),
      );

      expect(again).toMatchObject({ duplicate: true, statusApplied: false });
      expect(again.event.id).toBe(first.event.id);
      const { events } = await useCases.getShipmentTimeline(CALLER, SHIPMENT_ID);
      expect(events).toHaveLength(1);
      expect(shipments.advanced).toHaveLength(1);
    });

    it('applies the status on a resend when the first attempt to apply it failed', async () => {
      vi.spyOn(shipments, 'advanceShipment').mockRejectedValueOnce(new Error('database down'));
      await expect(useCases.ingestTrackingEvent(CALLER, eventInput())).rejects.toThrow(
        'database down',
      );

      const again = await useCases.ingestTrackingEvent(CALLER, eventInput());

      expect(again).toMatchObject({ duplicate: true, statusApplied: true });
      expect(shipments.advanced).toEqual([{ id: SHIPMENT_ID, to: 'in_transit' }]);
      expect((await useCases.getShipmentTimeline(CALLER, SHIPMENT_ID)).events).toHaveLength(1);
    });

    it('does not move the status back when an older, already applied event is resent', async () => {
      await useCases.ingestTrackingEvent(CALLER, eventInput({ occurredAt: at(1) }));
      await useCases.ingestTrackingEvent(
        CALLER,
        eventInput({ carrierStatus: 'Out for delivery', occurredAt: at(2) }),
      );

      const again = await useCases.ingestTrackingEvent(CALLER, eventInput({ occurredAt: at(1) }));

      expect(again).toMatchObject({ duplicate: true, statusApplied: false });
      expect(shipments.advanced.map((a) => a.to)).toEqual(['in_transit', 'out_for_delivery']);
    });

    it('does not apply a resent event that was stored as unmatched', async () => {
      const events = new InMemoryTrackingEventRepository();
      const ingestWith = (known: FakeShipments) =>
        makeTrackingUseCases({
          unmatchedLimit: 1000,
          unmatchedRetentionDays: 30,
          events,
          shipments: known,
          carriers: {
            findCarrier: () => Promise.resolve(carrierSummary()),
          },
          newId: () => crypto.randomUUID(),
          now: () => new Date(T0.getTime() + 24 * HOUR),
        }).ingestTrackingEvent(CALLER, eventInput());
      await ingestWith(new FakeShipments([]));
      // The shipment with this tracking code only shows up afterwards.
      const later = new FakeShipments();

      const again = await ingestWith(later);

      expect(again).toMatchObject({ duplicate: true, statusApplied: false });
      expect(again.event.shipmentId).toBeNull();
      expect(later.advanced).toEqual([]);
    });

    it('records an event that maps to no progress without touching the shipment', async () => {
      const result = await useCases.ingestTrackingEvent(
        CALLER,
        eventInput({ carrierStatus: 'Objeto postado' }),
      );

      expect(result).toMatchObject({ duplicate: false, statusApplied: false });
      expect(shipments.advanced).toEqual([]);
    });

    it('stores unknown wording as unknown and does not move the shipment', async () => {
      const result = await useCases.ingestTrackingEvent(
        CALLER,
        eventInput({ carrierStatus: 'Algo novo' }),
      );

      expect(result.event.normalizedStatus).toBe('unknown');
      expect(result.statusApplied).toBe(false);
    });

    it('keeps an event for an unknown tracking code as unmatched', async () => {
      const result = await useCases.ingestTrackingEvent(
        CALLER,
        eventInput({ trackingCode: 'NOPE' }),
      );

      expect(result.event.shipmentId).toBeNull();
      expect(result.statusApplied).toBe(false);
      expect(shipments.advanced).toEqual([]);
    });

    it('rejects an unknown carrier', async () => {
      await expect(
        useCases.ingestTrackingEvent(
          CALLER,
          eventInput({ carrierId: '6f1c1d4e-0000-4000-8000-0000000000ff' }),
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('keeps an out-of-order event in the timeline without moving the status back', async () => {
      await useCases.ingestTrackingEvent(
        CALLER,
        eventInput({ carrierStatus: 'In transit', occurredAt: at(1) }),
      );
      await useCases.ingestTrackingEvent(
        CALLER,
        eventInput({ carrierStatus: 'Out for delivery', occurredAt: at(3) }),
      );
      // Arrives last but happened between the two.
      const late = await useCases.ingestTrackingEvent(
        CALLER,
        eventInput({ carrierStatus: 'Arrived at hub', occurredAt: at(2) }),
      );

      expect(late.statusApplied).toBe(false);
      const { events } = await useCases.getShipmentTimeline(CALLER, SHIPMENT_ID);
      expect(events.map((e) => e.snapshot().carrierStatus)).toEqual([
        'In transit',
        'Arrived at hub',
        'Out for delivery',
      ]);
      expect(shipments.advanced.map((a) => a.to)).toEqual(['in_transit', 'out_for_delivery']);
    });

    it.each([
      ['Out for delivery', 'out_for_delivery'],
      ['Entregue', 'delivered'],
    ])(
      'moves a dispatched shipment straight to a first report of %j',
      async (carrierStatus, to) => {
        const result = await useCases.ingestTrackingEvent(CALLER, eventInput({ carrierStatus }));

        expect(result.statusApplied).toBe(true);
        expect(shipments.advanced).toEqual([{ id: SHIPMENT_ID, to }]);
      },
    );

    it('follows the latest report when the steps arrive out of order', async () => {
      const results = [
        await useCases.ingestTrackingEvent(
          CALLER,
          eventInput({ carrierStatus: 'Out for delivery', occurredAt: at(2) }),
        ),
        await useCases.ingestTrackingEvent(CALLER, eventInput({ occurredAt: at(1) })),
        await useCases.ingestTrackingEvent(
          CALLER,
          eventInput({ carrierStatus: 'Entregue', occurredAt: at(3) }),
        ),
      ];

      expect(results.map((r) => r.statusApplied)).toEqual([true, false, true]);
      expect((await shipments.findShipment(CALLER, SHIPMENT_ID))?.status).toBe('delivered');
      expect((await useCases.getShipmentTimeline(CALLER, SHIPMENT_ID)).events).toHaveLength(3);
    });

    it('does not move backwards even when the later report is an earlier step', async () => {
      await useCases.ingestTrackingEvent(
        CALLER,
        eventInput({ carrierStatus: 'Out for delivery', occurredAt: at(1) }),
      );

      const backwards = await useCases.ingestTrackingEvent(
        CALLER,
        eventInput({ occurredAt: at(2) }),
      );

      expect(backwards.statusApplied).toBe(false);
      expect((await shipments.findShipment(CALLER, SHIPMENT_ID))?.status).toBe('out_for_delivery');
    });

    it('stores an event the shipment cannot follow and reports the status as not applied', async () => {
      // A shipment on its way back cannot be delivered.
      shipments = new FakeShipments([shipmentSummary({ status: 'returning' })]);
      useCases = makeTrackingUseCases({
        unmatchedLimit: 1000,
        unmatchedRetentionDays: 30,
        events: new InMemoryTrackingEventRepository(),
        shipments,
        carriers: {
          findCarrier: () => Promise.resolve(carrierSummary()),
        },
        newId: () => crypto.randomUUID(),
        now: () => new Date(T0.getTime() + 24 * HOUR),
      });

      const result = await useCases.ingestTrackingEvent(
        CALLER,
        eventInput({ carrierStatus: 'Entregue' }),
      );

      expect(result).toMatchObject({ duplicate: false, statusApplied: false });
      expect((await useCases.getShipmentTimeline(CALLER, SHIPMENT_ID)).events).toHaveLength(1);
    });

    it('records a future-dated event without applying it or letting it block later ones', async () => {
      const wrong = await useCases.ingestTrackingEvent(
        CALLER,
        eventInput({ occurredAt: new Date('2099-01-01T00:00:00.000Z') }),
      );
      expect(wrong).toMatchObject({ duplicate: false, statusApplied: false });
      expect(shipments.advanced).toEqual([]);

      const real = [
        await useCases.ingestTrackingEvent(CALLER, eventInput({ occurredAt: at(1) })),
        await useCases.ingestTrackingEvent(
          CALLER,
          eventInput({ carrierStatus: 'Out for delivery', occurredAt: at(2) }),
        ),
        await useCases.ingestTrackingEvent(
          CALLER,
          eventInput({ carrierStatus: 'Entregue', occurredAt: at(3) }),
        ),
      ];

      expect(real.map((r) => r.statusApplied)).toEqual([true, true, true]);
      expect((await useCases.getShipmentTimeline(CALLER, SHIPMENT_ID)).events).toHaveLength(4);
    });

    it('still ignores a future-dated event when it is resent', async () => {
      const report = eventInput({ occurredAt: new Date('2099-01-01T00:00:00.000Z') });
      await useCases.ingestTrackingEvent(CALLER, report);

      const again = await useCases.ingestTrackingEvent(CALLER, report);

      expect(again).toMatchObject({ duplicate: true, statusApplied: false });
      expect(shipments.advanced).toEqual([]);
    });

    it('hands the carrier time of the event to Shipments', async () => {
      await useCases.ingestTrackingEvent(CALLER, eventInput({ occurredAt: at(2) }));

      expect(shipments.advancedAt).toEqual([at(2)]);
    });

    it.each(['Objeto postado', 'Destinatario ausente', 'Aguardando retirada na agencia'])(
      'does not let the later informational event %j block a progress report',
      async (carrierStatus) => {
        await useCases.ingestTrackingEvent(
          CALLER,
          eventInput({ carrierStatus, occurredAt: at(5) }),
        );

        const earlier = await useCases.ingestTrackingEvent(
          CALLER,
          eventInput({ occurredAt: at(1) }),
        );

        expect(earlier.statusApplied).toBe(true);
        expect(shipments.advanced).toEqual([{ id: SHIPMENT_ID, to: 'in_transit' }]);
      },
    );

    it('keeps the event and reports it not applied when Shipments refuses its time', async () => {
      vi.spyOn(shipments, 'advanceShipment').mockRejectedValueOnce(
        new BusinessRuleViolationError('too early', { code: 'SHIPMENT_EVENT_BEFORE_DISPATCH' }),
      );

      const result = await useCases.ingestTrackingEvent(CALLER, eventInput());

      expect(result).toMatchObject({ duplicate: false, statusApplied: false });
      expect((await useCases.getShipmentTimeline(CALLER, SHIPMENT_ID)).events).toHaveLength(1);
    });

    it('does not re-apply a status the shipment already has', async () => {
      shipments = new FakeShipments([shipmentSummary({ status: 'in_transit' })]);
      useCases = makeTrackingUseCases({
        unmatchedLimit: 1000,
        unmatchedRetentionDays: 30,
        events: new InMemoryTrackingEventRepository(),
        shipments,
        carriers: {
          findCarrier: () => Promise.resolve(carrierSummary()),
        },
        newId: () => crypto.randomUUID(),
        now: () => new Date(T0.getTime() + 24 * HOUR),
      });

      const result = await useCases.ingestTrackingEvent(CALLER, eventInput());

      expect(result.statusApplied).toBe(false);
      expect(shipments.advanced).toEqual([]);
    });
  });

  describe('getShipmentTimeline', () => {
    it('returns the shipment and its events oldest first', async () => {
      await useCases.ingestTrackingEvent(
        CALLER,
        eventInput({ carrierStatus: 'Out for delivery', occurredAt: at(3) }),
      );
      await useCases.ingestTrackingEvent(
        CALLER,
        eventInput({ carrierStatus: 'In transit', occurredAt: at(1) }),
      );

      const { shipment, events } = await useCases.getShipmentTimeline(CALLER, SHIPMENT_ID);

      expect(shipment.id).toBe(SHIPMENT_ID);
      expect(events.map((e) => e.normalizedStatus)).toEqual(['in_transit', 'out_for_delivery']);
    });

    it('fails for an unknown shipment', async () => {
      await expect(
        useCases.getShipmentTimeline(CALLER, '6f1c1d4e-0000-4000-8000-0000000000ff'),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });
});
describe('purge of unmatched events', () => {
  it('deletes only unmatched events older than the retention period', async () => {
    const events = new InMemoryTrackingEventRepository();
    const at = (now: Date, known: FakeShipments) =>
      makeTrackingUseCases({
        events,
        shipments: known,
        carriers: {
          findCarrier: () => Promise.resolve(carrierSummary()),
        },
        newId: () => crypto.randomUUID(),
        now: () => now,
        unmatchedLimit: 1000,
        unmatchedRetentionDays: 30,
      });
    const today = new Date('2026-12-16T12:00:00.000Z');
    const old = new Date('2026-11-15T12:00:00.000Z');
    const unknown = new FakeShipments([]);
    const stale = await at(old, unknown).ingestTrackingEvent(
      CALLER,
      eventInput({ carrierStatus: 'Old' }),
    );
    const recent = await at(today, unknown).ingestTrackingEvent(
      CALLER,
      eventInput({ carrierStatus: 'Recent' }),
    );
    const matched = await at(old, new FakeShipments()).ingestTrackingEvent(
      CALLER,
      eventInput({ carrierStatus: 'Matched' }),
    );

    expect(await at(today, unknown).purgeUnmatchedEvents(CALLER)).toBe(1);

    expect(await events.findById(stale.event.id)).toBeNull();
    expect(await events.findById(recent.event.id)).not.toBeNull();
    expect(await events.findById(matched.event.id)).not.toBeNull();
  });
});
