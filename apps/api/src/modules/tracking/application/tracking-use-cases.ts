import type { CallerContext } from '../../../shared/application/caller-context.js';
import { requirePermission } from '../../../shared/application/authorization.js';
import {
  BusinessRuleViolationError,
  NotFoundError,
  RateLimitedError,
} from '../../../shared/errors/application-error.js';
import type { CarriersApi } from '../../carriers/index.js';
import type { ProgressStatus, ShipmentsApi } from '../../shipments/index.js';
import type { NormalizedStatus } from '../domain/carrier-status.js';
import { TrackingEvent, type TrackingEventInput } from '../domain/tracking-event.js';
import type { TrackingEventRepository } from '../domain/tracking-event.repository.js';

export interface TrackingUseCaseDeps {
  events: TrackingEventRepository;
  shipments: Pick<ShipmentsApi, 'findShipment' | 'findShipmentByTrackingCode' | 'advanceShipment'>;
  carriers: Pick<CarriersApi, 'findCarrier'>;
  newId: () => string;
  now: () => Date;
  /** Unmatched events accepted per carrier in any 24 hours (ADR-008). */
  unmatchedLimit: number;
  unmatchedRetentionDays: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Normalized statuses that move a shipment; the others are recorded but change nothing. */
const PROGRESS: Partial<Record<NormalizedStatus, ProgressStatus>> = {
  in_transit: 'in_transit',
  out_for_delivery: 'out_for_delivery',
  delivered: 'delivered',
  returning: 'returning',
  returned: 'returned',
  lost: 'lost',
};

export interface IngestResult {
  event: TrackingEvent;
  duplicate: boolean;
  /** True when this event moved the shipment to a new status. */
  statusApplied: boolean;
}

/**
 * Records a carrier event, idempotently, then asks Shipments to follow it. The event is stored
 * first (the fact is never lost); the status is applied only when the event is the latest progress
 * report of the timeline, not future-dated, and Shipments accepts the transition. A resend runs that step again with the stored
 * event, so a status that failed to apply is recovered. An event for an unknown tracking code is
 * kept as unmatched (no `shipmentId`).
 */
export function makeIngestTrackingEvent({
  events,
  shipments,
  carriers,
  newId,
  now,
  unmatchedLimit,
}: TrackingUseCaseDeps) {
  return async (caller: CallerContext, input: TrackingEventInput): Promise<IngestResult> => {
    requirePermission(caller, 'tracking:write');
    if (!(await carriers.findCarrier(caller, input.carrierId))) {
      throw new NotFoundError('Carrier', input.carrierId);
    }
    const shipment = await shipments.findShipmentByTrackingCode(
      caller,
      input.carrierId,
      input.trackingCode.trim(),
    );

    const candidate = TrackingEvent.record({
      ...input,
      id: newId(),
      shipmentId: shipment?.id ?? null,
      now: now(),
    });
    // Resends of a stored event are always accepted; only new unmatched ones count. Concurrent
    // requests may pass the check together, which only lets the cap be exceeded slightly.
    if (!shipment && !(await events.isRecorded(candidate))) {
      const since = new Date(now().getTime() - DAY_MS);
      if ((await events.countUnmatchedSince(input.carrierId, since)) >= unmatchedLimit) {
        throw new RateLimitedError('Too many events with unknown tracking codes', {
          code: 'TRACKING_UNMATCHED_LIMIT',
        });
      }
    }
    const { event, duplicate } = await events.add(candidate);
    // A stored event only ever moves the shipment it was recorded on; unmatched ones move none.
    if (!shipment || event.shipmentId !== shipment.id) {
      return { event, duplicate, statusApplied: false };
    }

    const target = PROGRESS[event.normalizedStatus];
    if (!target || target === shipment.status) return { event, duplicate, statusApplied: false };

    // Only the latest progress report may move the shipment; a late, out-of-order one is just
    // history. Informational events (no progress status) and future-dated ones do not compete.
    const timeline = await events.listByShipment(shipment.id);
    const latest = timeline
      .filter((entry) => PROGRESS[entry.normalizedStatus] && !entry.isFutureDated)
      .at(-1);
    if (latest?.id !== event.id) return { event, duplicate, statusApplied: false };

    try {
      await shipments.advanceShipment(caller, shipment.id, target, event.occurredAt);
    } catch (error) {
      // The event stays recorded; an inconsistent carrier report must not lose the fact.
      if (error instanceof BusinessRuleViolationError) {
        return { event, duplicate, statusApplied: false };
      }
      throw error;
    }
    return { event, duplicate, statusApplied: true };
  };
}

export function makeGetShipmentTimeline({ events, shipments }: TrackingUseCaseDeps) {
  return async (caller: CallerContext, shipmentId: string) => {
    requirePermission(caller, 'tracking:read');
    const shipment = await shipments.findShipment(caller, shipmentId);
    if (!shipment) throw new NotFoundError('Shipment', shipmentId);
    return { shipment, events: await events.listByShipment(shipmentId) };
  };
}

/** Deletes unmatched events past the retention period; matched events are never deleted. */
export function makePurgeUnmatchedEvents({
  events,
  now,
  unmatchedRetentionDays,
}: TrackingUseCaseDeps) {
  return async (caller: CallerContext): Promise<number> => {
    requirePermission(caller, 'tracking:write');
    return events.deleteUnmatchedBefore(
      new Date(now().getTime() - unmatchedRetentionDays * DAY_MS),
    );
  };
}

export type TrackingUseCases = {
  ingestTrackingEvent: ReturnType<typeof makeIngestTrackingEvent>;
  getShipmentTimeline: ReturnType<typeof makeGetShipmentTimeline>;
  purgeUnmatchedEvents: ReturnType<typeof makePurgeUnmatchedEvents>;
};

export function makeTrackingUseCases(deps: TrackingUseCaseDeps): TrackingUseCases {
  return {
    ingestTrackingEvent: makeIngestTrackingEvent(deps),
    getShipmentTimeline: makeGetShipmentTimeline(deps),
    purgeUnmatchedEvents: makePurgeUnmatchedEvents(deps),
  };
}
