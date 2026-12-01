import {
  QuoteProviderError,
  type CarrierQuoteInput,
  type CarrierQuoteProvider,
  type ServiceOffer,
} from '../../domain/quote-provider.js';

const VALIDITY_MS = 24 * 60 * 60 * 1000;
const EXPRESS_DECLARED_VALUE_LIMIT_CENTS = 1_000_000;

/** Deterministic spread (0.90–1.30) so carriers price differently but always the same. */
function carrierFactor(carrierId: string): number {
  const sum = [...carrierId].reduce((total, char) => total + char.charCodeAt(0), 0);
  return 0.9 + (sum % 41) / 100;
}

function billableKg({ weightGrams, lengthMm, widthMm, heightMm }: CarrierQuoteInput['request']) {
  const cubicKg = (lengthMm * widthMm * heightMm) / 1000 / 6000;
  return Math.max(weightGrams / 1000, cubicKg);
}

/**
 * Stand-in for real carrier integrations. Prices depend on the first CEP digit (distance zone from
 * an origin at zone 0), the billable weight and a per-carrier factor. Special destinations exercise
 * the failure paths: CEP `98…` makes the carrier unavailable, `99…` has no coverage, and a declared
 * value above R$ 10.000,00 is refused by the express service.
 */
export function createMockQuoteProvider(): CarrierQuoteProvider {
  return {
    quote({ carrierId, request, now }, signal) {
      if (signal.aborted) {
        return Promise.reject(new QuoteProviderError('PROVIDER_TIMEOUT', 'The carrier timed out'));
      }
      if (request.destinationCep.startsWith('98')) {
        return Promise.reject(
          new QuoteProviderError('CARRIER_UNAVAILABLE', 'The carrier service is unavailable'),
        );
      }

      const standard = { serviceCode: 'standard', serviceName: 'Standard' };
      const express = { serviceCode: 'express', serviceName: 'Express' };
      if (request.destinationCep.startsWith('99')) {
        const failure = { code: 'NO_COVERAGE', message: 'The destination is not covered' };
        return Promise.resolve([
          { ...standard, failure },
          { ...express, failure },
        ]);
      }

      const zone = Number(request.destinationCep[0]);
      const standardPrice = Math.round(
        (1200 + zone * 350 + billableKg(request) * 450) * carrierFactor(carrierId),
      );
      const standardDays = 2 + Math.ceil(zone / 2);
      const validUntil = new Date(now.getTime() + VALIDITY_MS);

      const offers: ServiceOffer[] = [
        { ...standard, priceCents: standardPrice, leadTimeBusinessDays: standardDays, validUntil },
        request.declaredValueCents > EXPRESS_DECLARED_VALUE_LIMIT_CENTS
          ? {
              ...express,
              failure: {
                code: 'DECLARED_VALUE_LIMIT_EXCEEDED',
                message: 'The declared value exceeds the express service limit',
              },
            }
          : {
              ...express,
              priceCents: Math.round(standardPrice * 1.6),
              leadTimeBusinessDays: Math.max(1, Math.ceil(standardDays / 2)),
              validUntil,
            },
      ];
      return Promise.resolve(offers);
    },
  };
}
