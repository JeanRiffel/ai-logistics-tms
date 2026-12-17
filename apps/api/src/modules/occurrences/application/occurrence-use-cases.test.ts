import { beforeEach, describe, expect, it } from 'vitest';
import { NotFoundError } from '../../../shared/errors/application-error.js';
import { InMemoryOccurrenceRepository } from '../testing/in-memory-occurrence-repository.js';
import {
  EVENT_ID,
  fakeNeighbours,
  OTHER_SHIPMENT_ID,
  SHIPMENT_ID,
  T0,
  UNKNOWN_ID,
  UNMATCHED_EVENT_ID,
} from '../testing/occurrence-fixtures.js';
import {
  actorOf,
  makeOccurrenceUseCases,
  makeSummarizeOccurrences,
  type OccurrenceUseCases,
} from './occurrence-use-cases.js';
import { CALLER } from '../../../testing/callers.js';

const asUser = (name: string) => ({ ...CALLER, callerId: `id-${name}`, name });
const ana = asUser('ana');
const bruno = asUser('bruno');

const command = (overrides = {}) => ({
  shipmentId: SHIPMENT_ID,
  type: 'delay' as const,
  severity: 'medium' as const,
  cause: 'Hub backlog',
  description: 'No movement for 3 days',
  ...overrides,
});

describe('occurrence use cases', () => {
  let useCases: OccurrenceUseCases;
  let seq: number;

  beforeEach(() => {
    seq = 0;
    useCases = makeOccurrenceUseCases({
      occurrences: new InMemoryOccurrenceRepository(),
      ...fakeNeighbours(),
      newId: () => `6f1c1d4e-0000-4000-8000-${String(++seq).padStart(12, '0')}`,
      now: () => new Date(T0.getTime() + seq * 1000),
    });
  });

  describe('openOccurrence', () => {
    it('opens a manual occurrence for an existing shipment', async () => {
      const o = (await useCases.openOccurrence(CALLER, command())).snapshot();

      expect(o).toMatchObject({
        shipmentId: SHIPMENT_ID,
        trackingEventId: null,
        source: 'manual',
        status: 'open',
      });
    });

    it('opens from a tracking event, deriving the shipment and keeping the evidence', async () => {
      const o = (
        await useCases.openOccurrence(
          CALLER,
          command({
            shipmentId: undefined,
            trackingEventId: EVENT_ID,
            type: 'failed_delivery_attempt',
          }),
        )
      ).snapshot();

      expect(o).toMatchObject({
        shipmentId: SHIPMENT_ID,
        trackingEventId: EVENT_ID,
        source: 'tracking_event',
      });
    });

    it('refuses an event of another shipment, an unmatched event and an unknown event', async () => {
      await expect(
        useCases.openOccurrence(
          CALLER,
          command({ shipmentId: OTHER_SHIPMENT_ID, trackingEventId: EVENT_ID }),
        ),
      ).rejects.toMatchObject({ code: 'TRACKING_EVENT_SHIPMENT_MISMATCH' });
      await expect(
        useCases.openOccurrence(
          CALLER,
          command({ shipmentId: undefined, trackingEventId: UNMATCHED_EVENT_ID }),
        ),
      ).rejects.toMatchObject({ code: 'TRACKING_EVENT_NOT_MATCHED' });
      await expect(
        useCases.openOccurrence(
          CALLER,
          command({ shipmentId: undefined, trackingEventId: UNKNOWN_ID }),
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('needs a shipment or an event, and the shipment must exist', async () => {
      await expect(
        useCases.openOccurrence(CALLER, command({ shipmentId: undefined })),
      ).rejects.toMatchObject({
        kind: 'validation',
      });
      await expect(
        useCases.openOccurrence(CALLER, command({ shipmentId: UNKNOWN_ID })),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('refuses a second active occurrence of the same shipment, type and cause', async () => {
      await useCases.openOccurrence(CALLER, command());

      await expect(
        useCases.openOccurrence(CALLER, command({ cause: ' HUB backlog ' })),
      ).rejects.toMatchObject({
        code: 'OCCURRENCE_ALREADY_OPEN',
      });
      // A different cause, type or shipment is a different problem.
      await useCases.openOccurrence(CALLER, command({ cause: 'weather' }));
      await useCases.openOccurrence(CALLER, command({ type: 'damage' }));
      await useCases.openOccurrence(CALLER, command({ shipmentId: OTHER_SHIPMENT_ID }));
    });

    it('allows a new one after the earlier one was closed', async () => {
      const first = await useCases.openOccurrence(CALLER, command());
      await useCases.closeOccurrence(CALLER, {
        id: first.id,
        reason: 'false_positive',
        note: 'Rule misfired',
      });

      await expect(useCases.openOccurrence(CALLER, command())).resolves.toBeDefined();
    });
  });

  describe('handling', () => {
    it('assigns, investigates, resolves and closes, leaving an auditable history', async () => {
      const { id } = await useCases.openOccurrence(ana, command());

      await useCases.assignOccurrence(ana, { id, assignee: 'bruno' });
      await useCases.addNote(bruno, { id, note: 'Called the carrier' });
      await useCases.resolveOccurrence(bruno, {
        id,
        outcome: 'delivered',
        summary: 'Delivered next day',
      });
      const closed = await useCases.closeOccurrence(ana, { id, reason: 'resolved' });

      const snapshot = closed.snapshot();
      expect(snapshot.status).toBe('closed');
      expect(snapshot.actions.map((a) => [a.kind, a.actor])).toEqual([
        ['opened', 'ana'],
        ['assigned', 'ana'],
        ['note', 'bruno'],
        ['resolved', 'bruno'],
        ['closed', 'ana'],
      ]);
      expect((await useCases.getOccurrence(CALLER, id)).snapshot().actions).toHaveLength(5);
    });

    it('records the caller as the actor, verified, on every step', async () => {
      const opened = await useCases.openOccurrence(ana, command());
      await useCases.addNote(bruno, { id: opened.id, note: 'Looking into it' });

      const actions = (await useCases.getOccurrence(CALLER, opened.id)).snapshot().actions;
      expect(actions.map((a) => [a.actor, a.verified])).toEqual([
        ['ana', true],
        ['bruno', true],
      ]);
    });

    it('names the caller by id when it has no name, and the user an assistant acts for', () => {
      expect(actorOf({ ...CALLER, name: undefined, callerId: 'system:seed' })).toBe('system:seed');
      expect(
        actorOf({ ...CALLER, name: undefined, callerId: 'ai-assistant', onBehalfOf: 'user-1' }),
      ).toBe('ai-assistant (for user-1)');
    });

    it('refuses an invalid step without changing anything', async () => {
      const { id } = await useCases.openOccurrence(CALLER, command());

      await expect(
        useCases.closeOccurrence(CALLER, { id, reason: 'resolved' }),
      ).rejects.toMatchObject({ code: 'OCCURRENCE_INVALID_TRANSITION' });
      expect((await useCases.getOccurrence(CALLER, id)).snapshot().actions).toHaveLength(1);
    });

    it('refuses to reopen into a collision with an active occurrence', async () => {
      const first = await useCases.openOccurrence(CALLER, command());
      await useCases.closeOccurrence(CALLER, {
        id: first.id,
        reason: 'false_positive',
        note: 'x',
      });
      await useCases.openOccurrence(CALLER, command());

      await expect(useCases.reopenOccurrence(CALLER, { id: first.id })).rejects.toMatchObject({
        code: 'OCCURRENCE_ALREADY_OPEN',
      });
    });

    it('fails for an unknown occurrence', async () => {
      await expect(useCases.getOccurrence(CALLER, UNKNOWN_ID)).rejects.toBeInstanceOf(
        NotFoundError,
      );
      await expect(
        useCases.assignOccurrence(CALLER, { id: UNKNOWN_ID, assignee: 'bruno' }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe('listOccurrences', () => {
    it('filters and paginates, newest first', async () => {
      const a = await useCases.openOccurrence(CALLER, command({ cause: 'a' }));
      const b = await useCases.openOccurrence(CALLER, command({ cause: 'b', severity: 'high' }));
      await useCases.openOccurrence(CALLER, command({ cause: 'c', shipmentId: OTHER_SHIPMENT_ID }));
      await useCases.assignOccurrence(CALLER, { id: a.id, assignee: 'bruno' });

      const base = { limit: 50, offset: 0 };
      expect(
        (await useCases.listOccurrences(CALLER, { ...base, shipmentId: SHIPMENT_ID })).items.map(
          (o) => o.id,
        ),
      ).toEqual([b.id, a.id]);
      expect(
        (await useCases.listOccurrences(CALLER, { ...base, status: 'in_progress' })).total,
      ).toBe(1);
      expect(
        (await useCases.listOccurrences(CALLER, { ...base, severity: 'high' })).items[0]?.id,
      ).toBe(b.id);
      expect(
        (await useCases.listOccurrences(CALLER, { ...base, assignee: 'bruno' })).items[0]?.id,
      ).toBe(a.id);
      expect(await useCases.listOccurrences(CALLER, { limit: 1, offset: 1 })).toMatchObject({
        total: 3,
      });
    });
  });
});

describe('summarize occurrences', () => {
  it('counts occurrences by status and severity, leaving out empty ones', async () => {
    const repository = new InMemoryOccurrenceRepository();
    let seq = 0;
    const useCases = makeOccurrenceUseCases({
      occurrences: repository,
      ...fakeNeighbours(),
      newId: () => `6f1c1d4e-0000-4000-8000-${String(++seq).padStart(12, '0')}`,
      now: () => new Date(T0.getTime() + seq * 1000),
    });
    await useCases.openOccurrence(CALLER, command({ severity: 'high', cause: 'a' }));
    const second = await useCases.openOccurrence(CALLER, command({ severity: 'high', cause: 'b' }));
    await useCases.assignOccurrence(CALLER, { id: second.id, assignee: 'bruno' });

    expect(await makeSummarizeOccurrences({ occurrences: repository })(CALLER)).toEqual({
      open: { high: 1 },
      in_progress: { high: 1 },
    });
  });
});
