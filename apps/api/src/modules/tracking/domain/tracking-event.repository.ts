import type { TrackingEvent } from './tracking-event.js';

export interface AddEventResult {
  /** The stored event: the new one, or the earlier one when this was a duplicate. */
  event: TrackingEvent;
  duplicate: boolean;
}

/**
 * Port implemented by the persistence adapter. Events are append-only; the one exception is the
 * retention of unmatched events (ADR-008).
 */
export interface TrackingEventRepository {
  /**
   * Stores the event unless one with the same (`carrierId`, `trackingCode`, `carrierStatus`,
   * `occurredAt`) exists; then the existing one is returned and nothing is written.
   */
  add(event: TrackingEvent): Promise<AddEventResult>;
  findById(id: string): Promise<TrackingEvent | null>;
  /** The shipment's events in timeline order (carrier time, arrival time, id). */
  listByShipment(shipmentId: string): Promise<TrackingEvent[]>;
  /** Whether this carrier report is already stored (the identity `add` uses). */
  isRecorded(event: TrackingEvent): Promise<boolean>;
  /** Unmatched events of the carrier recorded at or after `since`. */
  countUnmatchedSince(carrierId: string, since: Date): Promise<number>;
  /** Removes unmatched events recorded before `instant`; returns how many. */
  deleteUnmatchedBefore(instant: Date): Promise<number>;
}
