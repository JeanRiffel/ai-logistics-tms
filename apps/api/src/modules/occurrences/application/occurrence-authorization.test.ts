import { describe, it } from 'vitest';
import { expectPermission, type Operations } from '../../../testing/expect-permission.js';
import { createOccurrencesApi } from '../index.js';
import { InMemoryOccurrenceRepository } from '../testing/in-memory-occurrence-repository.js';
import { fakeNeighbours } from '../testing/occurrence-fixtures.js';
import { makeOccurrenceUseCases } from './occurrence-use-cases.js';

describe('occurrences authorization', () => {
  const occurrences = new InMemoryOccurrenceRepository();
  const useCases = makeOccurrenceUseCases({
    occurrences,
    ...fakeNeighbours(),
    newId: () => 'id',
    now: () => new Date(),
  });
  const api = createOccurrencesApi({
    db: {} as never,
    repository: occurrences,
    ...fakeNeighbours(),
  });

  it.each([
    ['openOccurrence', 'occurrences:write', (c) => useCases.openOccurrence(c, {} as never)],
    ['getOccurrence', 'occurrences:read', (c) => useCases.getOccurrence(c, 'x')],
    [
      'listOccurrences',
      'occurrences:read',
      (c) => useCases.listOccurrences(c, { limit: 1, offset: 0 }),
    ],
    ['summarizeOccurrences', 'occurrences:read', (c) => useCases.summarizeOccurrences(c)],
    [
      'assignOccurrence',
      'occurrences:write',
      (c) => useCases.assignOccurrence(c, { id: 'x', actor: 'a', assignee: 'b' }),
    ],
    [
      'addNote',
      'occurrences:write',
      (c) => useCases.addNote(c, { id: 'x', actor: 'a', note: 'n' }),
    ],
    [
      'resolveOccurrence',
      'occurrences:write',
      (c) =>
        useCases.resolveOccurrence(c, { id: 'x', actor: 'a', outcome: 'delivered', summary: 's' }),
    ],
    [
      'closeOccurrence',
      'occurrences:write',
      (c) => useCases.closeOccurrence(c, { id: 'x', actor: 'a', reason: 'false_positive' }),
    ],
    [
      'reopenOccurrence',
      'occurrences:write',
      (c) => useCases.reopenOccurrence(c, { id: 'x', actor: 'a' }),
    ],
    ['findOccurrence', 'occurrences:read', (c) => api.findOccurrence(c, 'x')],
    ['API openOccurrence', 'occurrences:write', (c) => api.openOccurrence(c, {} as never)],
    [
      'API listOccurrences',
      'occurrences:read',
      (c) => api.listOccurrences(c, { limit: 1, offset: 0 }),
    ],
  ] satisfies Operations)('%s takes %s', (_name, permission, operation) =>
    expectPermission(permission, operation),
  );
});
