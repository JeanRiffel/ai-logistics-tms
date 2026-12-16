import { compareTimeline, TrackingEvent } from '../domain/tracking-event.js';
import type {
  AddEventResult,
  TrackingEventRepository,
} from '../domain/tracking-event.repository.js';

const copy = (event: TrackingEvent) => TrackingEvent.restore(event.snapshot());

/** Test double with the same observable behavior as the PostgreSQL adapter. */
export class InMemoryTrackingEventRepository implements TrackingEventRepository {
  private rows: TrackingEvent[] = [];

  add(event: TrackingEvent): Promise<AddEventResult> {
    const key = event.snapshot();
    const existing = this.rows.find((row) => {
      const other = row.snapshot();
      return (
        other.carrierId === key.carrierId &&
        other.trackingCode === key.trackingCode &&
        other.carrierStatus === key.carrierStatus &&
        other.occurredAt.getTime() === key.occurredAt.getTime()
      );
    });
    if (existing) return Promise.resolve({ event: copy(existing), duplicate: true });
    this.rows.push(copy(event));
    return Promise.resolve({ event, duplicate: false });
  }

  findById(id: string): Promise<TrackingEvent | null> {
    const row = this.rows.find((r) => r.id === id);
    return Promise.resolve(row ? copy(row) : null);
  }

  listByShipment(shipmentId: string): Promise<TrackingEvent[]> {
    return Promise.resolve(
      this.rows
        .filter((row) => row.shipmentId === shipmentId)
        .sort((a, b) => compareTimeline(a.snapshot(), b.snapshot()))
        .map(copy),
    );
  }

  isRecorded(event: TrackingEvent): Promise<boolean> {
    const key = event.snapshot();
    return Promise.resolve(
      this.rows.some((row) => {
        const other = row.snapshot();
        return (
          other.carrierId === key.carrierId &&
          other.trackingCode === key.trackingCode &&
          other.carrierStatus === key.carrierStatus &&
          other.occurredAt.getTime() === key.occurredAt.getTime()
        );
      }),
    );
  }

  countUnmatchedSince(carrierId: string, since: Date): Promise<number> {
    return Promise.resolve(
      this.rows.filter((row) => {
        const other = row.snapshot();
        return other.carrierId === carrierId && !other.shipmentId && other.recordedAt >= since;
      }).length,
    );
  }

  deleteUnmatchedBefore(instant: Date): Promise<number> {
    const before = this.rows.length;
    this.rows = this.rows.filter(
      (row) => row.shipmentId !== null || row.snapshot().recordedAt >= instant,
    );
    return Promise.resolve(before - this.rows.length);
  }
}
