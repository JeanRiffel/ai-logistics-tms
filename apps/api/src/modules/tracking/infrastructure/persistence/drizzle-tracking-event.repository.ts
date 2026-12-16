import { and, asc, count, eq, gte, isNull, lt } from 'drizzle-orm';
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
      // The conflicting row exists (only old unmatched events are deleted), so it is found.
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

    async isRecorded(event) {
      const { carrierId, trackingCode, carrierStatus, occurredAt } = event.snapshot();
      const [row] = await db
        .select({ id: trackingEvents.id })
        .from(trackingEvents)
        .where(
          and(
            eq(trackingEvents.carrierId, carrierId),
            eq(trackingEvents.trackingCode, trackingCode),
            eq(trackingEvents.carrierStatus, carrierStatus),
            eq(trackingEvents.occurredAt, occurredAt),
          ),
        )
        .limit(1);
      return row !== undefined;
    },

    async countUnmatchedSince(carrierId, since) {
      const [row] = await db
        .select({ total: count() })
        .from(trackingEvents)
        .where(
          and(
            eq(trackingEvents.carrierId, carrierId),
            isNull(trackingEvents.shipmentId),
            gte(trackingEvents.recordedAt, since),
          ),
        );
      return row?.total ?? 0;
    },

    async deleteUnmatchedBefore(instant) {
      const removed = await db
        .delete(trackingEvents)
        .where(and(isNull(trackingEvents.shipmentId), lt(trackingEvents.recordedAt, instant)))
        .returning({ id: trackingEvents.id });
      return removed.length;
    },
  };
}
