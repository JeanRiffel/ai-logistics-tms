import {
  BusinessRuleViolationError,
  NotFoundError,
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
}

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
}: TrackingUseCaseDeps) {
  return async (input: TrackingEventInput): Promise<IngestResult> => {
    if (!(await carriers.findCarrier(input.carrierId))) {
      throw new NotFoundError('Carrier', input.carrierId);
    }
    const shipment = await shipments.findShipmentByTrackingCode(
      input.carrierId,
      input.trackingCode.trim(),
    );

    const candidate = TrackingEvent.record({
      ...input,
      id: newId(),
      shipmentId: shipment?.id ?? null,
      now: now(),
    });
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
      await shipments.advanceShipment(shipment.id, target, event.occurredAt);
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
  return async (shipmentId: string) => {
    const shipment = await shipments.findShipment(shipmentId);
    if (!shipment) throw new NotFoundError('Shipment', shipmentId);
    return { shipment, events: await events.listByShipment(shipmentId) };
  };
}

export type TrackingUseCases = {
  ingestTrackingEvent: ReturnType<typeof makeIngestTrackingEvent>;
  getShipmentTimeline: ReturnType<typeof makeGetShipmentTimeline>;
};

export function makeTrackingUseCases(deps: TrackingUseCaseDeps): TrackingUseCases {
  return {
    ingestTrackingEvent: makeIngestTrackingEvent(deps),
    getShipmentTimeline: makeGetShipmentTimeline(deps),
  };
}
