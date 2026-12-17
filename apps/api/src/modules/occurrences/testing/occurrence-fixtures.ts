import type { ShipmentSummary } from '../../shipments/index.js';
import type { TrackingEventSummary } from '../../tracking/index.js';
import type { OpenOccurrenceInput } from '../domain/occurrence.js';

export const T0 = new Date('2026-12-01T10:00:00.000Z');
export const HOUR = 60 * 60 * 1000;

export const SHIPMENT_ID = '6f1c1d4e-0000-4000-8000-0000000000d1';
export const OTHER_SHIPMENT_ID = '6f1c1d4e-0000-4000-8000-0000000000d2';
export const EVENT_ID = '6f1c1d4e-0000-4000-8000-0000000000e1';
export const UNMATCHED_EVENT_ID = '6f1c1d4e-0000-4000-8000-0000000000e2';
export const OCCURRENCE_ID = '6f1c1d4e-0000-4000-8000-0000000000f1';
export const UNKNOWN_ID = '6f1c1d4e-0000-4000-8000-0000000000ff';

export function shipmentSummary(id = SHIPMENT_ID): ShipmentSummary {
  return {
    id,
    orderId: '6f1c1d4e-0000-4000-8000-0000000000a0',
    carrierId: '6f1c1d4e-0000-4000-8000-0000000000c1',
    trackingCode: 'BR123456789',
    status: 'in_transit',
  };
}

export function eventSummary(overrides: Partial<TrackingEventSummary> = {}): TrackingEventSummary {
  return {
    id: EVENT_ID,
    shipmentId: SHIPMENT_ID,
    carrierStatus: 'Tentativa de entrega',
    normalizedStatus: 'delivery_attempt_failed',
    occurredAt: T0,
    ...overrides,
  };
}

/** Fakes of the public APIs of Shipments and Tracking. */
export function fakeNeighbours() {
  const shipments = new Map([
    [SHIPMENT_ID, shipmentSummary()],
    [OTHER_SHIPMENT_ID, shipmentSummary(OTHER_SHIPMENT_ID)],
  ]);
  const events = new Map([
    [EVENT_ID, eventSummary()],
    [UNMATCHED_EVENT_ID, eventSummary({ id: UNMATCHED_EVENT_ID, shipmentId: null })],
  ]);
  return {
    shipments: {
      findShipment: (_caller: unknown, id: string) => Promise.resolve(shipments.get(id) ?? null),
    },
    tracking: {
      findEvent: (_caller: unknown, id: string) => Promise.resolve(events.get(id) ?? null),
    },
  };
}

export function openInput(overrides: Partial<OpenOccurrenceInput> = {}): OpenOccurrenceInput {
  return {
    id: OCCURRENCE_ID,
    actionId: '6f1c1d4e-0000-4000-8000-000000000a01',
    shipmentId: SHIPMENT_ID,
    trackingEventId: null,
    type: 'delay',
    severity: 'medium',
    cause: 'Carrier hub backlog',
    description: 'No movement for 3 days',
    source: 'manual',
    actor: 'ana',
    now: T0,
    ...overrides,
  };
}

let sequence = 0;
/** A unique step for each call, so action ids never repeat in a test. */
export function step(actor = 'ana', hours = 1) {
  sequence += 1;
  return {
    actionId: `6f1c1d4e-0000-4000-8000-${String(1000 + sequence).padStart(12, '0')}`,
    actor,
    now: new Date(T0.getTime() + hours * HOUR),
  };
}
