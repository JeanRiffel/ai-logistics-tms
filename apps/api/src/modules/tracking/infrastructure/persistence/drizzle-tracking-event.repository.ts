import { and, asc, eq } from 'drizzle-orm';
import type { Database } from '../../../../shared/database/database.js';
import { TrackingEvent } from '../../domain/tracking-event.js';
import type { TrackingEventRepository } from '../../domain/tracking-event.repository.js';
import { trackingEvents } from './tracking.schema.js';

export function createDrizzleTrackingEventRepository(db: Database): TrackingEventRepository {
  return {
    async add(event) {
      const values = event.snapshot();
      const inserted = await db
        .insert(trackingEvents)
        .values(values)
        .onConflictDoNothing()
        .returning({ id: trackingEvents.id });
      if (inserted.length > 0) return { event, duplicate: false };

      const [existing] = await db
        .select()
        .from(trackingEvents)
        .where(
          and(
            eq(trackingEvents.carrierId, values.carrierId),
            eq(trackingEvents.trackingCode, values.trackingCode),
            eq(trackingEvents.carrierStatus, values.carrierStatus),
            eq(trackingEvents.occurredAt, values.occurredAt),
          ),
        )
        .limit(1);
      // The conflicting row exists (events are never deleted), so `existing` is always found.
      return { event: TrackingEvent.restore(existing as typeof values), duplicate: true };
    },

    async findById(id) {
      const [row] = await db
        .select()
        .from(trackingEvents)
        .where(eq(trackingEvents.id, id))
        .limit(1);
      return row ? TrackingEvent.restore(row) : null;
    },

    async listByShipment(shipmentId) {
      const rows = await db
        .select()
        .from(trackingEvents)
        .where(eq(trackingEvents.shipmentId, shipmentId))
        .orderBy(
          asc(trackingEvents.occurredAt),
          asc(trackingEvents.recordedAt),
          asc(trackingEvents.id),
        );
      return rows.map((row) => TrackingEvent.restore(row));
    },
  };
}
