import { describe, expect, it } from 'vitest';
import { describePeriod, lastDays, today, toQuery } from './operations-period';

const at = (iso: string) => new Date(iso);

describe('today', () => {
  it('starts at midnight in São Paulo (UTC-3) and ends at the next midnight', () => {
    expect(toQuery(today(at('2026-12-16T15:00:00Z')))).toEqual({
      from: '2026-12-16T03:00:00.000Z',
      to: '2026-12-17T03:00:00.000Z',
    });
  });

  it('is still the previous day in São Paulo before 03:00 UTC', () => {
    expect(toQuery(today(at('2026-12-17T02:59:59.999Z')))).toEqual({
      from: '2026-12-16T03:00:00.000Z',
      to: '2026-12-17T03:00:00.000Z',
    });
    expect(toQuery(today(at('2026-12-17T03:00:00.000Z'))).from).toBe('2026-12-17T03:00:00.000Z');
  });

  it('crosses a month and a year', () => {
    expect(toQuery(today(at('2026-12-31T20:00:00Z')))).toEqual({
      from: '2026-12-31T03:00:00.000Z',
      to: '2027-01-01T03:00:00.000Z',
    });
  });

  it('follows a zone with daylight saving time', () => {
    // New York moved to UTC-4 on 2026-03-08: that day is 23 hours long.
    expect(toQuery(today(at('2026-03-08T12:00:00Z'), 'America/New_York'))).toEqual({
      from: '2026-03-08T05:00:00.000Z',
      to: '2026-03-09T04:00:00.000Z',
    });
  });
});

describe('lastDays', () => {
  it('covers whole days ending with today', () => {
    expect(toQuery(lastDays(7, at('2026-12-16T15:00:00Z')))).toEqual({
      from: '2026-12-10T03:00:00.000Z',
      to: '2026-12-17T03:00:00.000Z',
    });
  });

  it('crosses into the previous month', () => {
    expect(toQuery(lastDays(7, at('2026-12-03T12:00:00Z'))).from).toBe('2026-11-27T03:00:00.000Z');
  });

  it('is today for one day', () => {
    const now = at('2026-12-16T15:00:00Z');
    expect(lastDays(1, now)).toEqual(today(now));
  });
});

describe('describePeriod', () => {
  it('names one day, or the first and last day of several', () => {
    const now = at('2026-12-16T15:00:00Z');
    expect(describePeriod(today(now))).toBe('16 Dec 2026');
    expect(describePeriod(lastDays(7, now))).toBe('10–16 Dec 2026');
    expect(describePeriod(lastDays(7, at('2027-01-02T12:00:00Z')))).toBe(
      '27 Dec 2026 – 2 Jan 2027',
    );
  });
});
