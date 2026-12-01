import { describe, expect, it } from 'vitest';
import { addBusinessDays } from './business-days.js';

describe('addBusinessDays', () => {
  it.each([
    ['2026-12-01T10:00:00.000Z', 0, '2026-12-01T10:00:00.000Z'],
    ['2026-12-01T10:00:00.000Z', 3, '2026-12-04T10:00:00.000Z'], // Tue + 3 = Fri
    ['2026-12-04T10:00:00.000Z', 1, '2026-12-07T10:00:00.000Z'], // Fri + 1 = Mon
    ['2026-12-05T10:00:00.000Z', 1, '2026-12-07T10:00:00.000Z'], // Sat + 1 = Mon
    ['2026-12-01T10:00:00.000Z', 5, '2026-12-08T10:00:00.000Z'], // a full week
  ])('%s + %i business days', (from, days, expected) => {
    expect(addBusinessDays(new Date(from), days).toISOString()).toBe(expected);
  });

  it('does not mutate its input', () => {
    const from = new Date('2026-12-01T10:00:00.000Z');
    addBusinessDays(from, 4);
    expect(from.toISOString()).toBe('2026-12-01T10:00:00.000Z');
  });
});
