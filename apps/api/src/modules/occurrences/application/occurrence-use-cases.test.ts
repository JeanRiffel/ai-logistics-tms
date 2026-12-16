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
  makeOccurrenceUseCases,
  makeSummarizeOccurrences,
  type OccurrenceUseCases,
} from './occurrence-use-cases.js';

const command = (overrides = {}) => ({
  shipmentId: SHIPMENT_ID,
  type: 'delay' as const,
  severity: 'medium' as const,
  cause: 'Hub backlog',
  description: 'No movement for 3 days',
  actor: 'ana',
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
      const o = (await useCases.openOccurrence(command())).snapshot();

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
          command({ shipmentId: OTHER_SHIPMENT_ID, trackingEventId: EVENT_ID }),
        ),
      ).rejects.toMatchObject({ code: 'TRACKING_EVENT_SHIPMENT_MISMATCH' });
      await expect(
        useCases.openOccurrence(
          command({ shipmentId: undefined, trackingEventId: UNMATCHED_EVENT_ID }),
        ),
      ).rejects.toMatchObject({ code: 'TRACKING_EVENT_NOT_MATCHED' });
      await expect(
        useCases.openOccurrence(command({ shipmentId: undefined, trackingEventId: UNKNOWN_ID })),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('needs a shipment or an event, and the shipment must exist', async () => {
      await expect(
        useCases.openOccurrence(command({ shipmentId: undefined })),
      ).rejects.toMatchObject({
        kind: 'validation',
      });
      await expect(
        useCases.openOccurrence(command({ shipmentId: UNKNOWN_ID })),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('refuses a second active occurrence of the same shipment, type and cause', async () => {
      await useCases.openOccurrence(command());

      await expect(
        useCases.openOccurrence(command({ cause: ' HUB backlog ' })),
      ).rejects.toMatchObject({
        code: 'OCCURRENCE_ALREADY_OPEN',
      });
      // A different cause, type or shipment is a different problem.
      await useCases.openOccurrence(command({ cause: 'weather' }));
      await useCases.openOccurrence(command({ type: 'damage' }));
      await useCases.openOccurrence(command({ shipmentId: OTHER_SHIPMENT_ID }));
    });

    it('allows a new one after the earlier one was closed', async () => {
      const first = await useCases.openOccurrence(command());
      await useCases.closeOccurrence({
        id: first.id,
        actor: 'ana',
        reason: 'false_positive',
        note: 'Rule misfired',
      });

      await expect(useCases.openOccurrence(command())).resolves.toBeDefined();
    });
  });

  describe('handling', () => {
    it('assigns, investigates, resolves and closes, leaving an auditable history', async () => {
      const { id } = await useCases.openOccurrence(command());

      await useCases.assignOccurrence({ id, actor: 'ana', assignee: 'bruno' });
      await useCases.addNote({ id, actor: 'bruno', note: 'Called the carrier' });
      await useCases.resolveOccurrence({
        id,
        actor: 'bruno',
        outcome: 'delivered',
        summary: 'Delivered next day',
      });
      const closed = await useCases.closeOccurrence({ id, actor: 'ana', reason: 'resolved' });

      const snapshot = closed.snapshot();
      expect(snapshot.status).toBe('closed');
      expect(snapshot.actions.map((a) => [a.kind, a.actor])).toEqual([
        ['opened', 'ana'],
        ['assigned', 'ana'],
        ['note', 'bruno'],
        ['resolved', 'bruno'],
        ['closed', 'ana'],
      ]);
      expect((await useCases.getOccurrence(id)).snapshot().actions).toHaveLength(5);
    });

    it('refuses an invalid step without changing anything', async () => {
      const { id } = await useCases.openOccurrence(command());

      await expect(
        useCases.closeOccurrence({ id, actor: 'ana', reason: 'resolved' }),
      ).rejects.toMatchObject({ code: 'OCCURRENCE_INVALID_TRANSITION' });
      expect((await useCases.getOccurrence(id)).snapshot().actions).toHaveLength(1);
    });

    it('refuses to reopen into a collision with an active occurrence', async () => {
      const first = await useCases.openOccurrence(command());
      await useCases.closeOccurrence({
        id: first.id,
        actor: 'ana',
        reason: 'false_positive',
        note: 'x',
      });
      await useCases.openOccurrence(command());

      await expect(useCases.reopenOccurrence({ id: first.id, actor: 'ana' })).rejects.toMatchObject(
        {
          code: 'OCCURRENCE_ALREADY_OPEN',
        },
      );
    });

    it('fails for an unknown occurrence', async () => {
      await expect(useCases.getOccurrence(UNKNOWN_ID)).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        useCases.assignOccurrence({ id: UNKNOWN_ID, actor: 'ana', assignee: 'bruno' }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe('listOccurrences', () => {
    it('filters and paginates, newest first', async () => {
      const a = await useCases.openOccurrence(command({ cause: 'a' }));
      const b = await useCases.openOccurrence(command({ cause: 'b', severity: 'high' }));
      await useCases.openOccurrence(command({ cause: 'c', shipmentId: OTHER_SHIPMENT_ID }));
      await useCases.assignOccurrence({ id: a.id, actor: 'ana', assignee: 'bruno' });

      const base = { limit: 50, offset: 0 };
      expect(
        (await useCases.listOccurrences({ ...base, shipmentId: SHIPMENT_ID })).items.map(
          (o) => o.id,
        ),
      ).toEqual([b.id, a.id]);
      expect((await useCases.listOccurrences({ ...base, status: 'in_progress' })).total).toBe(1);
      expect((await useCases.listOccurrences({ ...base, severity: 'high' })).items[0]?.id).toBe(
        b.id,
      );
      expect((await useCases.listOccurrences({ ...base, assignee: 'bruno' })).items[0]?.id).toBe(
        a.id,
      );
      expect(await useCases.listOccurrences({ limit: 1, offset: 1 })).toMatchObject({ total: 3 });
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
    await useCases.openOccurrence(command({ severity: 'high', cause: 'a' }));
    const second = await useCases.openOccurrence(command({ severity: 'high', cause: 'b' }));
    await useCases.assignOccurrence({ id: second.id, assignee: 'bruno', actor: 'ana' });

    expect(await makeSummarizeOccurrences({ occurrences: repository })()).toEqual({
      open: { high: 1 },
      in_progress: { high: 1 },
    });
  });
});
