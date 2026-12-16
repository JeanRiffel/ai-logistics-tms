import { describe, expect, it } from 'vitest';
import { ApplicationError } from '../../../shared/errors/application-error.js';
import { openInput, step } from '../testing/occurrence-fixtures.js';
import { Occurrence, type OccurrenceStatus } from './occurrence.js';

const open = () => Occurrence.open(openInput());
const inProgress = () => {
  const o = open();
  o.assign('bruno', step());
  return o;
};
const resolved = () => {
  const o = inProgress();
  o.resolve('delivered', 'Delivered after contact', step());
  return o;
};
const closed = () => {
  const o = resolved();
  o.close('resolved', step());
  return o;
};

const code = (fn: () => void) => {
  try {
    fn();
  } catch (error) {
    return (error as ApplicationError).code;
  }
  return undefined;
};

describe('Occurrence', () => {
  describe('open', () => {
    it('starts open with its first history entry and a normalized cause', () => {
      const o = open().snapshot();

      expect(o).toMatchObject({ status: 'open', assignee: null, cause: 'carrier hub backlog' });
      expect(o.actions).toEqual([
        expect.objectContaining({
          kind: 'opened',
          actor: 'ana',
          fromStatus: null,
          toStatus: 'open',
        }),
      ]);
    });

    it.each([
      ['description', { description: ' ' }],
      ['cause', { cause: '' }],
      ['actor', { actor: ' ' }],
    ])('rejects an empty %s', (path, overrides) => {
      try {
        Occurrence.open(openInput(overrides));
        expect.unreachable();
      } catch (error) {
        expect((error as ApplicationError).details?.[0]?.path).toBe(`body.${path}`);
      }
    });
  });

  describe('assign', () => {
    it('starts the work and records who owns it', () => {
      const o = open();
      o.assign(' bruno ', step('ana'), 'Taking this one');

      expect(o.snapshot()).toMatchObject({ status: 'in_progress', assignee: 'bruno' });
      expect(o.snapshot().actions.at(-1)).toMatchObject({
        kind: 'assigned',
        note: 'Taking this one',
        fromStatus: 'open',
        toStatus: 'in_progress',
      });
    });

    it('replaces the owner of an occurrence already in progress', () => {
      const o = inProgress();
      o.assign('carla', step());

      expect(o.snapshot()).toMatchObject({ status: 'in_progress', assignee: 'carla' });
    });

    it.each([resolved, closed])('is refused once resolved or closed', (make) => {
      expect(code(() => make().assign('x', step()))).toBe('OCCURRENCE_INVALID_TRANSITION');
    });
  });

  describe('addNote', () => {
    it('appends a note without changing the status', () => {
      const o = inProgress();
      o.addNote('Carrier confirmed the parcel is at the hub', step());

      expect(o.snapshot().status).toBe('in_progress');
      expect(o.snapshot().actions.at(-1)).toMatchObject({
        kind: 'note',
        fromStatus: 'in_progress',
      });
    });

    it('is refused when closed and rejects an empty note', () => {
      expect(code(() => closed().addNote('late', step()))).toBe('OCCURRENCE_INVALID_TRANSITION');
      expect(() => open().addNote('  ', step())).toThrow(ApplicationError);
    });
  });

  describe('resolve', () => {
    it('records the outcome and the time', () => {
      const s = step();
      const o = inProgress();
      o.resolve('compensated', 'Customer refunded', s);

      expect(o.snapshot()).toMatchObject({
        status: 'resolved',
        resolution: { outcome: 'compensated', summary: 'Customer refunded' },
        resolvedAt: s.now,
      });
    });

    it('can resolve straight from open', () => {
      const o = open();
      o.resolve('delivered', 'Delivered meanwhile', step());

      expect(o.status).toBe('resolved');
    });

    it('needs a summary and is refused once resolved or closed', () => {
      expect(() => open().resolve('other', ' ', step())).toThrow(ApplicationError);
      expect(code(() => resolved().resolve('other', 'again', step()))).toBe(
        'OCCURRENCE_INVALID_TRANSITION',
      );
      expect(code(() => closed().resolve('other', 'again', step()))).toBe(
        'OCCURRENCE_INVALID_TRANSITION',
      );
    });
  });

  describe('close', () => {
    it('confirms a resolved occurrence', () => {
      const s = step();
      const o = resolved();
      o.close('resolved', s);

      expect(o.snapshot()).toMatchObject({
        status: 'closed',
        closeReason: 'resolved',
        closedAt: s.now,
      });
    });

    it('closes an unresolved occurrence as a false positive only with a reason', () => {
      expect(() => inProgress().close('false_positive', step())).toThrow(ApplicationError);

      const o = inProgress();
      o.close('false_positive', step(), 'The rule fired on a holiday');
      expect(o.snapshot()).toMatchObject({ status: 'closed', closeReason: 'false_positive' });
    });

    it.each([
      ['an unresolved one as resolved', () => open().close('resolved', step())],
      ['a resolved one as a false positive', () => resolved().close('false_positive', step(), 'x')],
      ['a closed one', () => closed().close('resolved', step())],
    ])('refuses closing %s', (_name, act) => {
      expect(code(act)).toBe('OCCURRENCE_INVALID_TRANSITION');
    });
  });

  describe('reopen', () => {
    it('brings a closed occurrence back, keeping the whole history', () => {
      const o = closed();
      const before = o.snapshot().actions.length;
      o.reopen(step(), 'Customer says it did not arrive');

      expect(o.snapshot()).toMatchObject({
        status: 'open',
        resolution: null,
        closeReason: null,
        resolvedAt: null,
        closedAt: null,
      });
      expect(o.snapshot().actions).toHaveLength(before + 1);
      expect(o.snapshot().actions.map((a) => a.kind)).toContain('resolved');
    });

    it.each<[OccurrenceStatus, () => Occurrence]>([
      ['open', open],
      ['in_progress', inProgress],
      ['resolved', resolved],
    ])('is refused when %s', (_status, make) => {
      expect(code(() => make().reopen(step()))).toBe('OCCURRENCE_INVALID_TRANSITION');
    });
  });

  it('keeps the history append-only and does not leak internal state through snapshots', () => {
    const o = inProgress();
    const snapshot = o.snapshot();
    snapshot.actions.pop();
    snapshot.status = 'closed';

    expect(o.snapshot().status).toBe('in_progress');
    expect(o.snapshot().actions.map((a) => a.kind)).toEqual(['opened', 'assigned']);
  });
});
