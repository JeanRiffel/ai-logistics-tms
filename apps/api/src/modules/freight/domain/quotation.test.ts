import { describe, expect, it } from 'vitest';
import { failure, HOUR, offer, ORDER_ID, request, T0 } from '../testing/quotation-fixtures.js';
import { assertParcelWithinLimits, Quotation, rankQuotes } from './quotation.js';

const ID = '6f1c1d4e-0000-4000-8000-0000000000f1';

const create = (quotes = [offer()]) =>
  Quotation.request({ id: ID, orderId: ORDER_ID, request, quotes, now: T0 });

describe('Quotation.request', () => {
  it('is quoted when at least one quote is valid', () => {
    expect(create([failure(), offer()]).status).toBe('quoted');
  });

  it('is no_quote when every quote failed or there are none', () => {
    expect(create([failure()]).status).toBe('no_quote');
    expect(create([]).status).toBe('no_quote');
  });

  it('accepts a free quote (price zero)', () => {
    expect(create([offer({ priceCents: 0 })]).status).toBe('quoted');
  });

  it.each([
    ['failure carrying a price', failure({ priceCents: 100 })],
    ['offer without price', offer({ priceCents: null })],
    ['negative price', offer({ priceCents: -1 })],
    ['price too large to store', offer({ priceCents: 2_147_483_648 })],
    ['zero lead time', offer({ leadTimeBusinessDays: 0 })],
    ['offer without validity', offer({ validUntil: null })],
  ])('rejects %s', (_label, quote) => {
    expect(() => create([quote])).toThrow(expect.objectContaining({ kind: 'validation' }));
  });

  it('rejects an invalid request snapshot', () => {
    expect(() =>
      Quotation.request({
        id: ID,
        orderId: ORDER_ID,
        request: { ...request, destinationCep: '123' },
        quotes: [],
        now: T0,
      }),
    ).toThrow(expect.objectContaining({ kind: 'validation' }));
  });
});

describe('assertParcelWithinLimits', () => {
  const largest = {
    ...request,
    weightGrams: 30_000_000,
    lengthMm: 20_000,
    widthMm: 20_000,
    heightMm: 20_000,
  };

  it('accepts the largest parcel', () => {
    expect(() => assertParcelWithinLimits(largest)).not.toThrow();
  });

  it.each(['weightGrams', 'lengthMm', 'widthMm', 'heightMm'] as const)(
    'refuses a parcel over the limit of %s',
    (field) => {
      expect(() => assertParcelWithinLimits({ ...largest, [field]: largest[field] + 1 })).toThrow(
        expect.objectContaining({ code: 'PARCEL_TOO_LARGE' }),
      );
    },
  );
});

describe('Quotation.select', () => {
  it('selects a valid quote and records it', () => {
    const quote = offer();
    const quotation = create([quote]);
    quotation.select(quote.id, new Date(T0.getTime() + HOUR));

    expect(quotation.status).toBe('selected');
    expect(quotation.selectedQuoteId).toBe(quote.id);
  });

  it('selects only once', () => {
    const [a, b] = [offer(), offer()];
    const quotation = create([a, b]);
    quotation.select(a.id, T0);
    expect(() => quotation.select(b.id, T0)).toThrow(
      expect.objectContaining({ kind: 'conflict', code: 'QUOTATION_ALREADY_SELECTED' }),
    );
  });

  it('refuses unknown, failed and expired quotes', () => {
    const failed = failure();
    const good = offer();
    const quotation = create([failed, good]);

    expect(() => quotation.select('nope', T0)).toThrow(
      expect.objectContaining({ kind: 'not_found' }),
    );
    expect(() => quotation.select(failed.id, T0)).toThrow(
      expect.objectContaining({ code: 'QUOTE_NOT_SELECTABLE' }),
    );
    expect(() => quotation.select(good.id, new Date(T0.getTime() + 24 * HOUR))).toThrow(
      expect.objectContaining({ code: 'QUOTE_EXPIRED' }),
    );
  });

  it('refuses to select from a quotation without valid quotes', () => {
    const failed = failure();
    expect(() => create([failed]).select(failed.id, T0)).toThrow(
      expect.objectContaining({ code: 'QUOTATION_HAS_NO_QUOTES' }),
    );
  });

  it('keeps the selected quote frozen', () => {
    const quote = offer();
    const quotation = create([quote]);
    quotation.select(quote.id, T0);
    const before = JSON.stringify(quotation.snapshot().quotes);
    quotation.expireIfDue(new Date(T0.getTime() + 48 * HOUR));
    expect(JSON.stringify(quotation.snapshot().quotes)).toBe(before);
    expect(quotation.status).toBe('selected');
  });
});

describe('Quotation.expireIfDue', () => {
  it('expires a quoted quotation once every valid quote is past its validity', () => {
    const quotation = create([offer(), failure()]);
    expect(quotation.expireIfDue(new Date(T0.getTime() + 23 * HOUR))).toBe(false);
    expect(quotation.expireIfDue(new Date(T0.getTime() + 24 * HOUR))).toBe(true);
    expect(quotation.status).toBe('expired');
    expect(() => quotation.select(quotation.snapshot().quotes[0]!.id, T0)).toThrow(
      expect.objectContaining({ code: 'QUOTE_EXPIRED' }),
    );
  });

  it('stays quoted while another quote is still valid', () => {
    const quotation = create([
      offer({ validUntil: new Date(T0.getTime() + HOUR) }),
      offer({ validUntil: new Date(T0.getTime() + 48 * HOUR) }),
    ]);
    expect(quotation.expireIfDue(new Date(T0.getTime() + 2 * HOUR))).toBe(false);
  });

  it('does not touch no_quote quotations', () => {
    expect(create([failure()]).expireIfDue(new Date(T0.getTime() + 99 * HOUR))).toBe(false);
  });
});

describe('rankQuotes', () => {
  const cheap = offer({ priceCents: 1000, leadTimeBusinessDays: 8 });
  const fast = offer({ priceCents: 3000, leadTimeBusinessDays: 1 });
  const middle = offer({ priceCents: 1500, leadTimeBusinessDays: 2 });
  const failed = failure();
  const quotes = [failed, fast, cheap, middle];

  it.each([
    ['cheapest', [cheap, middle, fast]],
    ['fastest', [fast, middle, cheap]],
    // scores: cheap 1+8=9, fast 3+1=4, middle 1.5+2=3.5
    ['balanced', [middle, fast, cheap]],
  ] as const)('ranks by %s with failed quotes last and unranked', (ranking, expected) => {
    const ranked = rankQuotes(quotes, ranking);

    expect(ranked.map((r) => r.quote.id)).toEqual([...expected.map((q) => q.id), failed.id]);
    expect(ranked.map((r) => r.rank)).toEqual([1, 2, 3, null]);
  });

  it('breaks ties deterministically and handles no valid quote', () => {
    const a = offer({ priceCents: 1000, leadTimeBusinessDays: 3 });
    const b = offer({ priceCents: 1000, leadTimeBusinessDays: 3 });
    const ids = rankQuotes([b, a], 'cheapest').map((r) => r.quote.id);
    expect(ids).toEqual([a.id, b.id].sort());
    expect(rankQuotes([failed], 'balanced')).toEqual([{ quote: failed, rank: null }]);
  });
});
