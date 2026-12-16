import { describe, expect, it } from 'vitest';
import { ApplicationError } from '../../../shared/errors/application-error.js';
import { eventInput, T0 } from '../testing/tracking-fixtures.js';
import { CLOCK_SKEW_TOLERANCE_MS, compareTimeline, TrackingEvent } from './tracking-event.js';

const ID = '6f1c1d4e-0000-4000-8000-0000000000e1';
const record = (overrides = {}, shipmentId: string | null = null) =>
  TrackingEvent.record({ ...eventInput(overrides), id: ID, shipmentId, now: T0 });

describe('TrackingEvent', () => {
  it('records the raw status, the normalized status, source and raw reference', () => {
    expect(record({ carrierStatus: ' Saiu para entrega ' }).snapshot()).toMatchObject({
      carrierStatus: 'Saiu para entrega',
      normalizedStatus: 'out_for_delivery',
      source: 'mock',
      rawReference: 'mock:evt-1',
      recordedAt: T0,
      shipmentId: null,
    });
  });

  it('keeps unknown wording as is with the unknown status', () => {
    expect(record({ carrierStatus: 'Novo status' }).snapshot()).toMatchObject({
      carrierStatus: 'Novo status',
      normalizedStatus: 'unknown',
    });
  });

  it('treats blank optional fields as absent', () => {
    expect(record({ location: '  ', rawReference: undefined }).snapshot()).toMatchObject({
      location: null,
      rawReference: null,
    });
  });

  it.each([
    ['carrierStatus', { carrierStatus: '  ' }],
    ['trackingCode', { trackingCode: '' }],
    ['source', { source: 'x'.repeat(51) }],
    ['occurredAt', { occurredAt: new Date('nope') }],
    ['occurredAt', { occurredAt: new Date('1999-12-31T23:59:59.999Z') }],
    ['occurredAt', { occurredAt: new Date('2100-01-01T00:00:00.000Z') }],
    ['location', { location: 'x'.repeat(201) }],
  ])('rejects an invalid %s', (path, overrides) => {
    try {
      record(overrides);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ApplicationError);
      expect((error as ApplicationError).details?.[0]?.path).toBe(`body.${path}`);
    }
  });

  it.each([
    ['in the past', -60_000, false],
    ['exactly at the tolerance', CLOCK_SKEW_TOLERANCE_MS, false],
    ['just beyond the tolerance', CLOCK_SKEW_TOLERANCE_MS + 1, true],
  ])('judges an event dated %s against its arrival', (_label, ahead, expected) => {
    const occurredAt = new Date(T0.getTime() + ahead);

    expect(record({ occurredAt }).isFutureDated).toBe(expected);
  });

  it('orders the timeline by carrier time, then arrival time, then id', () => {
    const base = record().snapshot();
    const later = { ...base, id: 'b', occurredAt: new Date(base.occurredAt.getTime() + 1) };
    const sameTimeArrivedLater = { ...base, id: 'a', recordedAt: new Date(T0.getTime() + 5) };
    const sameEverythingHigherId = { ...base, id: 'z' };
    const sorted = [later, sameEverythingHigherId, sameTimeArrivedLater, { ...base, id: 'c' }].sort(
      compareTimeline,
    );
    expect(sorted.map((e) => e.id)).toEqual(['c', 'z', 'a', 'b']);
  });
});
