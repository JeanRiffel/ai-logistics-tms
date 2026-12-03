import type { Quote, QuotationRequest } from '../domain/quotation.js';

export const T0 = new Date('2026-12-01T10:00:00.000Z');
export const HOUR = 60 * 60 * 1000;

export const ORDER_ID = '6f1c1d4e-0000-4000-8000-0000000000a0';
export const CARRIER_A = '6f1c1d4e-0000-4000-8000-0000000000c1';
export const CARRIER_B = '6f1c1d4e-0000-4000-8000-0000000000c2';

export const request: QuotationRequest = {
  destinationCep: '01310100',
  weightGrams: 600,
  lengthMm: 200,
  widthMm: 100,
  heightMm: 100,
  declaredValueCents: 10000,
};

let counter = 0;
export function offer(overrides: Partial<Quote> = {}): Quote {
  counter += 1;
  return {
    id: `6f1c1d4e-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    carrierId: CARRIER_A,
    serviceCode: 'standard',
    serviceName: 'Standard',
    priceCents: 2000,
    leadTimeBusinessDays: 5,
    validUntil: new Date(T0.getTime() + 24 * HOUR),
    failure: null,
    ...overrides,
  };
}

export function failure(overrides: Partial<Quote> = {}): Quote {
  return offer({
    priceCents: null,
    leadTimeBusinessDays: null,
    validUntil: null,
    failure: { code: 'NO_COVERAGE', message: 'Not covered' },
    ...overrides,
  });
}
