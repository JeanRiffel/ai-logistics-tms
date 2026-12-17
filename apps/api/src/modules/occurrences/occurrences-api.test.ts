import { describe, expect, it } from 'vitest';
import { createOccurrencesApi } from './index.js';
import { InMemoryOccurrenceRepository } from './testing/in-memory-occurrence-repository.js';
import { fakeNeighbours, SHIPMENT_ID, OTHER_SHIPMENT_ID } from './testing/occurrence-fixtures.js';
import { CALLER } from '../../testing/callers.js';

function build() {
  return createOccurrencesApi({
    db: {} as never,
    repository: new InMemoryOccurrenceRepository(),
    ...fakeNeighbours(),
  });
}

const open = (shipmentId: string, cause: string) => ({
  shipmentId,
  type: 'delay' as const,
  severity: 'medium' as const,
  cause,
  description: 'No movement',
  actor: 'ana',
});

describe('OccurrencesApi.listOccurrences', () => {
  it('lists summaries with the total, filtered and paged', async () => {
    const api = build();
    await api.openOccurrence(CALLER, open(SHIPMENT_ID, 'hub backlog'));
    await api.openOccurrence(CALLER, open(SHIPMENT_ID, 'weather'));
    await api.openOccurrence(CALLER, open(OTHER_SHIPMENT_ID, 'hub backlog'));

    const all = await api.listOccurrences(CALLER, { limit: 10, offset: 0 });
    expect(all.total).toBe(3);

    const mine = await api.listOccurrences(CALLER, {
      shipmentId: SHIPMENT_ID,
      limit: 1,
      offset: 0,
    });
    expect(mine.total).toBe(2);
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0]).toEqual({
      id: expect.any(String),
      shipmentId: SHIPMENT_ID,
      type: 'delay',
      severity: 'medium',
      status: 'open',
      assignee: null,
    });
  });

  it('returns nothing when no occurrence matches', async () => {
    const api = build();
    expect(await api.listOccurrences(CALLER, { status: 'closed', limit: 10, offset: 0 })).toEqual({
      items: [],
      total: 0,
    });
  });
});
