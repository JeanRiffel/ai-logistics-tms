import type { QuotationRequest, QuoteFailure } from './quotation.js';

/** What one carrier answered for one of its services. */
export type ServiceOffer = { serviceCode: string; serviceName: string } & (
  { priceCents: number; leadTimeBusinessDays: number; validUntil: Date } | { failure: QuoteFailure }
);

export interface CarrierQuoteInput {
  carrierId: string;
  request: QuotationRequest;
  now: Date;
}

/**
 * Port to a carrier's pricing capability. An implementation answers for every service it offers;
 * a service it cannot price is reported as a `failure` offer. When the carrier cannot be asked at
 * all it throws `QuoteProviderError`. The first adapter is a deterministic mock: no real carrier
 * API is called until this contract is stable.
 */
export interface CarrierQuoteProvider {
  quote(input: CarrierQuoteInput, signal: AbortSignal): Promise<ServiceOffer[]>;
}

export class QuoteProviderError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'QuoteProviderError';
  }
}
