import { describe, it } from 'vitest';
import { expectPermission, type Operations } from '../../../testing/expect-permission.js';
import { createTrackingApi } from '../index.js';
import { InMemoryTrackingEventRepository } from '../testing/in-memory-tracking-event-repository.js';
import { eventInput, FakeShipments } from '../testing/tracking-fixtures.js';
import { makeTrackingUseCases } from './tracking-use-cases.js';

describe('tracking authorization', () => {
  const events = new InMemoryTrackingEventRepository();
  const useCases = makeTrackingUseCases({
    events,
    shipments: new FakeShipments(),
    carriers: { findCarrier: () => Promise.resolve(null) },
    newId: () => 'id',
    now: () => new Date(),
    unmatchedLimit: 1,
    unmatchedRetentionDays: 30,
  });
  const api = createTrackingApi({ db: {} as never, repository: events });

  it.each([
    ['ingestTrackingEvent', 'tracking:write', (c) => useCases.ingestTrackingEvent(c, eventInput())],
    ['getShipmentTimeline', 'tracking:read', (c) => useCases.getShipmentTimeline(c, 'x')],
    ['purgeUnmatchedEvents', 'tracking:write', (c) => useCases.purgeUnmatchedEvents(c)],
    ['findEvent', 'tracking:read', (c) => api.findEvent(c, 'x')],
    ['listShipmentTimeline', 'tracking:read', (c) => api.listShipmentTimeline(c, 'x')],
  ] satisfies Operations)('%s takes %s', (_name, permission, operation) =>
    expectPermission(permission, operation),
  );
});
