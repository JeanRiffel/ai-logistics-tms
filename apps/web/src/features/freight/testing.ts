import type { Quotation, Quote } from '@tms/shared';

/** Fictitious data shared by the freight tests. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const validQuote: Quote = {
  id: id(1),
  carrierId: id(10),
  serviceCode: 'standard',
  serviceName: 'Standard',
  priceCents: 2590,
  leadTimeBusinessDays: 4,
  validUntil: '2026-01-11T12:00:00.000Z',
  failure: null,
  rank: 1,
};

export const failedQuote: Quote = {
  id: id(2),
  carrierId: id(11),
  serviceCode: 'express',
  serviceName: 'Express',
  priceCents: null,
  leadTimeBusinessDays: null,
  validUntil: null,
  failure: { code: 'NO_COVERAGE', message: 'The destination is not covered' },
  rank: null,
};

export const quotationResponse: Quotation = {
  id: id(100),
  orderId: id(200),
  status: 'quoted',
  request: {
    destinationCep: '01310100',
    weightGrams: 900,
    lengthMm: 230,
    widthMm: 160,
    heightMm: 40,
    declaredValueCents: 13980,
  },
  quotes: [validQuote, failedQuote],
  selectedQuoteId: null,
  createdAt: '2026-01-10T12:00:00.000Z',
  updatedAt: '2026-01-10T12:00:00.000Z',
};
