import type { TrackingEvent, TrackingTimeline } from '@tms/shared';

/** Fictitious data shared by the tracking tests. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const inTransitEvent: TrackingEvent = {
  id: id(1),
  shipmentId: id(300),
  carrierId: id(10),
  trackingCode: 'BR123456789',
  carrierStatus: 'Objeto em trânsito',
  normalizedStatus: 'in_transit',
  occurredAt: '2026-01-11T10:00:00.000Z',
  recordedAt: '2026-01-11T10:05:00.000Z',
  location: 'São Paulo/SP',
  source: 'mock',
  rawReference: null,
};

export const unmappedEvent: TrackingEvent = {
  ...inTransitEvent,
  id: id(2),
  carrierStatus: 'Aguardando retirada',
  normalizedStatus: 'unknown',
  occurredAt: '2026-01-12T08:00:00.000Z',
  recordedAt: '2026-01-12T08:01:00.000Z',
  location: null,
  source: 'manual',
};

export const timeline: TrackingTimeline = {
  shipmentId: id(300),
  shipmentStatus: 'in_transit',
  trackingCode: 'BR123456789',
  events: [inTransitEvent, unmappedEvent],
};
