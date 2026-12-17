import { OccurrenceSummarySchema, type Occurrence, type OccurrenceSummary } from '@tms/shared';

/** Fictitious data shared by the occurrence tests. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const openOccurrence: Occurrence = {
  id: id(500),
  shipmentId: id(300),
  trackingEventId: null,
  type: 'delay',
  severity: 'high',
  cause: 'hub congestion',
  description: 'The parcel has been at the Cajamar hub for two days.',
  source: 'manual',
  status: 'open',
  assignee: null,
  resolution: null,
  closeReason: null,
  resolvedAt: null,
  closedAt: null,
  createdAt: '2026-01-12T09:00:00.000Z',
  updatedAt: '2026-01-12T09:00:00.000Z',
  actions: [
    {
      id: id(601),
      kind: 'opened',
      actor: 'Ana Souza',
      verified: true,
      note: null,
      fromStatus: null,
      toStatus: 'open',
      createdAt: '2026-01-12T09:00:00.000Z',
    },
  ],
};

export const inProgressOccurrence: Occurrence = {
  ...openOccurrence,
  status: 'in_progress',
  assignee: 'Bruno Lima',
  updatedAt: '2026-01-12T10:00:00.000Z',
  actions: [
    ...openOccurrence.actions,
    {
      id: id(602),
      kind: 'assigned',
      actor: 'Ana Souza',
      verified: true,
      note: 'Bruno handles the Cajamar hub.',
      fromStatus: 'open',
      toStatus: 'in_progress',
      createdAt: '2026-01-12T10:00:00.000Z',
    },
    {
      id: id(603),
      kind: 'note',
      actor: 'Bruno Lima',
      verified: false,
      note: 'Carrier promises a new attempt tomorrow.',
      fromStatus: 'in_progress',
      toStatus: 'in_progress',
      createdAt: '2026-01-12T11:00:00.000Z',
    },
  ],
};

export const resolvedOccurrence: Occurrence = {
  ...inProgressOccurrence,
  status: 'resolved',
  resolution: { outcome: 'delivered', summary: 'Delivered one day late.' },
  resolvedAt: '2026-01-13T15:00:00.000Z',
  updatedAt: '2026-01-13T15:00:00.000Z',
  actions: [
    ...inProgressOccurrence.actions,
    {
      id: id(604),
      kind: 'resolved',
      actor: 'Bruno Lima',
      verified: true,
      note: 'Delivered one day late.',
      fromStatus: 'in_progress',
      toStatus: 'resolved',
      createdAt: '2026-01-13T15:00:00.000Z',
    },
  ],
};

export const closedOccurrence: Occurrence = {
  ...resolvedOccurrence,
  status: 'closed',
  closeReason: 'resolved',
  closedAt: '2026-01-14T08:00:00.000Z',
  updatedAt: '2026-01-14T08:00:00.000Z',
  actions: [
    ...resolvedOccurrence.actions,
    {
      id: id(605),
      kind: 'closed',
      actor: 'Ana Souza',
      verified: true,
      note: null,
      fromStatus: 'resolved',
      toStatus: 'closed',
      createdAt: '2026-01-14T08:00:00.000Z',
    },
  ],
};

export const fromTrackingOccurrence: Occurrence = {
  ...openOccurrence,
  id: id(501),
  trackingEventId: id(2),
  type: 'failed_delivery_attempt',
  severity: 'medium',
  cause: 'recipient absent',
  source: 'tracking_event',
};

/** The listing shape: the contract drops the history. */
export function summaryOf(occurrence: Occurrence): OccurrenceSummary {
  return OccurrenceSummarySchema.parse(occurrence);
}
