import { describe, expect, it } from 'vitest';
import { createTrackingApi } from './index.js';
import { TrackingEvent } from './domain/tracking-event.js';
import { InMemoryTrackingEventRepository } from './testing/in-memory-tracking-event-repository.js';
import { eventInput, HOUR, SHIPMENT_ID, T0 } from './testing/tracking-fixtures.js';
import { CALLER } from '../../testing/callers.js';

describe('TrackingApi.listShipmentTimeline', () => {
  it('returns the shipment events oldest first, without leaking the domain entity', async () => {
    const repository = new InMemoryTrackingEventRepository();
    const record = (id: string, carrierStatus: string, hours: number, shipmentId: string | null) =>
      repository.add(
        TrackingEvent.record({
          ...eventInput({ carrierStatus, occurredAt: new Date(T0.getTime() + hours * HOUR) }),
          id,
          shipmentId,
          now: T0,
        }),
      );
    await record('e2', 'Out for delivery', 2, SHIPMENT_ID);
    await record('e1', 'In transit', 1, SHIPMENT_ID);
    await record('e3', 'Other shipment', 3, 'other-shipment');
    const api = createTrackingApi({ db: {} as never, repository });

    const timeline = await api.listShipmentTimeline(CALLER, SHIPMENT_ID);

    expect(timeline.map((event) => event.id)).toEqual(['e1', 'e2']);
    expect(timeline[0]).toEqual({
      id: 'e1',
      shipmentId: SHIPMENT_ID,
      carrierStatus: 'In transit',
      normalizedStatus: 'in_transit',
      occurredAt: new Date(T0.getTime() + HOUR),
      location: 'São Paulo/SP',
    });
    expect(timeline[0]).not.toBeInstanceOf(TrackingEvent);
  });

  it('returns an empty list when the shipment has no events', async () => {
    const api = createTrackingApi({
      db: {} as never,
      repository: new InMemoryTrackingEventRepository(),
    });
    expect(await api.listShipmentTimeline(CALLER, SHIPMENT_ID)).toEqual([]);
  });
});
