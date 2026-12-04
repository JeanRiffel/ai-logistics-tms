import { describe, expect, it } from 'vitest';
import { HOUR, shipmentInput, T0 } from '../testing/shipment-fixtures.js';
import { FINAL_STATUSES, Shipment, type ProgressStatus, type ShipmentStatus } from './shipment.js';

const T1 = new Date(T0.getTime() + HOUR);
const T2 = new Date(T0.getTime() + 2 * HOUR);

function dispatched(): Shipment {
  const shipment = Shipment.create(shipmentInput());
  shipment.dispatch('TRK-1', T0);
  return shipment;
}

/** A shipment walked along a path of progress statuses starting from `dispatched`. */
function at(...path: ProgressStatus[]): Shipment {
  const shipment = dispatched();
  path.forEach((status) => shipment.advance(status, T1, T1));
  return shipment;
}

describe('Shipment.create', () => {
  it('starts created, without tracking code or dates', () => {
    const shipment = Shipment.create(shipmentInput());
    expect(shipment.snapshot()).toMatchObject({
      status: 'created',
      trackingCode: null,
      dispatchedAt: null,
      deliveredAt: null,
      agreedPriceCents: 2500,
      createdAt: T0,
    });
  });

  it('accepts a free shipment (price zero)', () => {
    expect(Shipment.create(shipmentInput({ agreedPriceCents: 0 })).status).toBe('created');
  });

  it.each([
    ['zero weight', { parcel: { weightGrams: 0, lengthMm: 1, widthMm: 1, heightMm: 1 } }],
    ['negative price', { agreedPriceCents: -1 }],
    ['malformed CEP', { destination: { ...shipmentInput().destination, cep: '123' } }],
  ])('rejects %s', (_label, overrides) => {
    expect(() => Shipment.create(shipmentInput(overrides))).toThrow(
      expect.objectContaining({ kind: 'validation' }),
    );
  });
});

describe('Shipment.dispatch', () => {
  it('moves created to dispatched with a trimmed tracking code and the dispatch time', () => {
    const shipment = Shipment.create(shipmentInput());
    shipment.dispatch('  TRK-1 ', T1);

    expect(shipment.snapshot()).toMatchObject({
      status: 'dispatched',
      trackingCode: 'TRK-1',
      dispatchedAt: T1,
      updatedAt: T1,
    });
  });

  it.each(['', '   ', 'x'.repeat(101)])(
    'requires a tracking code of 1–100 characters (%j)',
    (code) => {
      const shipment = Shipment.create(shipmentInput());
      expect(() => shipment.dispatch(code, T1)).toThrow(
        expect.objectContaining({ kind: 'validation' }),
      );
      expect(shipment.status).toBe('created');
    },
  );

  it('cannot dispatch twice or after cancelling', () => {
    expect(() => dispatched().dispatch('TRK-2', T1)).toThrow(
      expect.objectContaining({ code: 'SHIPMENT_INVALID_TRANSITION' }),
    );
    const cancelled = Shipment.create(shipmentInput());
    cancelled.cancel(T1);
    expect(() => cancelled.dispatch('TRK-2', T1)).toThrow(
      expect.objectContaining({ code: 'SHIPMENT_INVALID_TRANSITION' }),
    );
  });
});

const PROGRESS_STATUSES: ProgressStatus[] = [
  'in_transit',
  'out_for_delivery',
  'delivered',
  'returning',
  'returned',
  'lost',
];

describe('Shipment.advance', () => {
  it.each<[string, ProgressStatus[], ShipmentStatus]>([
    ['delivery', ['in_transit', 'out_for_delivery', 'delivered'], 'delivered'],
    [
      'return from the last mile',
      ['in_transit', 'out_for_delivery', 'returning', 'returned'],
      'returned',
    ],
    ['return from transit', ['in_transit', 'returning', 'returned'], 'returned'],
    ['loss', ['in_transit', 'lost'], 'lost'],
  ])('follows the %s path', (_label, path, expected) => {
    expect(at(...path).status).toBe(expected);
  });

  it('sets deliveredAt when, and only when, the shipment is delivered', () => {
    const shipment = at('in_transit', 'out_for_delivery');
    expect(shipment.snapshot().deliveredAt).toBeNull();

    shipment.advance('delivered', T2, T2);
    expect(shipment.snapshot()).toMatchObject({ deliveredAt: T2, updatedAt: T2 });
    expect(at('in_transit', 'lost').snapshot().deliveredAt).toBeNull();
  });

  // Forward moves, including skipped steps, are allowed; every other pair is refused.
  it.each<[ShipmentStatus, ProgressStatus[], ProgressStatus[]]>([
    ['dispatched', [], PROGRESS_STATUSES],
    [
      'in_transit',
      ['in_transit'],
      ['out_for_delivery', 'delivered', 'returning', 'returned', 'lost'],
    ],
    ['out_for_delivery', ['out_for_delivery'], ['delivered', 'returning', 'returned']],
    ['returning', ['returning'], ['returned']],
  ])('from %s moves only forward', (from, path, allowed) => {
    for (const to of PROGRESS_STATUSES) {
      const shipment = at(...path);
      expect(shipment.status).toBe(from);
      if (allowed.includes(to)) {
        shipment.advance(to, T2, T2);
        expect(shipment.status).toBe(to);
      } else {
        expect(() => shipment.advance(to, T2, T2)).toThrow(
          expect.objectContaining({ kind: 'business_rule', code: 'SHIPMENT_INVALID_TRANSITION' }),
        );
        expect(shipment.status).toBe(from);
      }
    }
  });

  it('records deliveredAt when delivery is the first report after dispatch', () => {
    const shipment = dispatched();
    shipment.advance('delivered', T1, T2);

    expect(shipment.snapshot()).toMatchObject({ status: 'delivered', deliveredAt: T1 });
  });

  it('refuses to progress a shipment that was not dispatched', () => {
    expect(() => Shipment.create(shipmentInput()).advance('in_transit', T1, T1)).toThrow(
      expect.objectContaining({ code: 'SHIPMENT_INVALID_TRANSITION' }),
    );
  });

  it('takes deliveredAt from the carrier time and updatedAt from the platform time', () => {
    const shipment = at('in_transit', 'out_for_delivery');
    shipment.advance('delivered', T1, T2);

    expect(shipment.snapshot()).toMatchObject({ deliveredAt: T1, updatedAt: T2 });
  });

  it('keeps timestamps monotonic: nothing happens before the dispatch', () => {
    const shipment = Shipment.create(shipmentInput());
    shipment.dispatch('TRK-1', T1);

    expect(() => shipment.advance('in_transit', T0, T2)).toThrow(
      expect.objectContaining({ kind: 'business_rule', code: 'SHIPMENT_EVENT_BEFORE_DISPATCH' }),
    );
    expect(shipment.status).toBe('dispatched');
    shipment.advance('in_transit', T1, T2);
    expect(shipment.status).toBe('in_transit');
  });

  it.each<ProgressStatus>(['delivered', 'returned', 'lost'])(
    'never leaves the final status %s',
    (final) => {
      const paths: Record<string, ProgressStatus[]> = {
        delivered: ['in_transit', 'out_for_delivery', 'delivered'],
        returned: ['in_transit', 'returning', 'returned'],
        lost: ['in_transit', 'lost'],
      };
      const shipment = at(...(paths[final] as ProgressStatus[]));
      for (const to of PROGRESS_STATUSES) {
        expect(() => shipment.advance(to, T2, T2)).toThrow(
          expect.objectContaining({ code: 'SHIPMENT_INVALID_TRANSITION' }),
        );
      }
      expect(() => shipment.cancel(T2)).toThrow(
        expect.objectContaining({ code: 'SHIPMENT_INVALID_TRANSITION' }),
      );
      expect(FINAL_STATUSES).toContain(final);
    },
  );
});

describe('Shipment.cancel', () => {
  it('cancels a created shipment', () => {
    const shipment = Shipment.create(shipmentInput());
    shipment.cancel(T1);
    expect(shipment.snapshot()).toMatchObject({ status: 'cancelled', updatedAt: T1 });
  });

  it('is not an ordinary transition once dispatched', () => {
    expect(() => dispatched().cancel(T1)).toThrow(
      expect.objectContaining({ code: 'SHIPMENT_INVALID_TRANSITION' }),
    );
    expect(() => at('in_transit').cancel(T1)).toThrow(
      expect.objectContaining({ code: 'SHIPMENT_INVALID_TRANSITION' }),
    );
  });

  it('cannot cancel twice', () => {
    const shipment = Shipment.create(shipmentInput());
    shipment.cancel(T1);
    expect(() => shipment.cancel(T2)).toThrow(
      expect.objectContaining({ code: 'SHIPMENT_INVALID_TRANSITION' }),
    );
  });
});

it('snapshot and restore do not share mutable state', () => {
  const shipment = Shipment.create(shipmentInput());
  const snapshot = shipment.snapshot();
  snapshot.parcel.weightGrams = 1;
  snapshot.destination.city = 'Outra';
  expect(shipment.snapshot().parcel.weightGrams).toBe(600);
  expect(shipment.snapshot().destination.city).toBe('São Paulo');
});
