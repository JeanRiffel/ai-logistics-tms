import { describe, expect, it } from 'vitest';
import { QuoteProviderError } from '../../domain/quote-provider.js';
import { CARRIER_A, CARRIER_B, request, T0 } from '../../testing/quotation-fixtures.js';
import { createMockQuoteProvider } from './mock-quote-provider.js';

const provider = createMockQuoteProvider();
const signal = new AbortController().signal;
const ask = (carrierId = CARRIER_A, overrides = {}) =>
  provider.quote({ carrierId, request: { ...request, ...overrides }, now: T0 }, signal);

describe('mock quote provider', () => {
  it('is deterministic', async () => {
    expect(await ask()).toEqual(await ask());
  });

  it('offers standard and a faster, pricier express service valid for 24 hours', async () => {
    const [standard, express] = await ask();

    expect(standard).toMatchObject({ serviceCode: 'standard' });
    expect(express).toMatchObject({ serviceCode: 'express' });
    if (!('priceCents' in standard!) || !('priceCents' in express!)) throw new Error('offers');
    expect(express.priceCents).toBeGreaterThan(standard.priceCents);
    expect(express.leadTimeBusinessDays).toBeLessThan(standard.leadTimeBusinessDays);
    expect(standard.validUntil).toEqual(new Date(T0.getTime() + 24 * 60 * 60 * 1000));
  });

  it('prices farther zones and heavier parcels higher, and carriers differently', async () => {
    const price = async (carrier: string, overrides = {}) => {
      const [standard] = await ask(carrier, overrides);
      return (standard as { priceCents: number }).priceCents;
    };
    expect(await price(CARRIER_A, { destinationCep: '70000000' })).toBeGreaterThan(
      await price(CARRIER_A),
    );
    expect(await price(CARRIER_A, { weightGrams: 20000 })).toBeGreaterThan(await price(CARRIER_A));
    expect(await price(CARRIER_B)).not.toBe(await price(CARRIER_A));
  });

  it('reports no coverage for CEP 99…', async () => {
    const offers = await ask(CARRIER_A, { destinationCep: '99000000' });
    expect(offers).toHaveLength(2);
    expect(offers.every((o) => 'failure' in o && o.failure.code === 'NO_COVERAGE')).toBe(true);
  });

  it('refuses a high declared value on express only', async () => {
    const [standard, express] = await ask(CARRIER_A, { declaredValueCents: 1_000_001 });
    expect(standard).toHaveProperty('priceCents');
    expect(express).toMatchObject({ failure: { code: 'DECLARED_VALUE_LIMIT_EXCEEDED' } });
  });

  it('throws a provider error for CEP 98… and when already aborted', async () => {
    await expect(ask(CARRIER_A, { destinationCep: '98000000' })).rejects.toMatchObject({
      code: 'CARRIER_UNAVAILABLE',
    });
    const aborted = AbortSignal.abort();
    await expect(
      provider.quote({ carrierId: CARRIER_A, request, now: T0 }, aborted),
    ).rejects.toBeInstanceOf(QuoteProviderError);
  });
});
