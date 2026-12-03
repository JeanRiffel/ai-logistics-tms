import { ApplicationError, NotFoundError } from '../../../shared/errors/application-error.js';
import {
  parcelTooLarge,
  quotationAlreadySelected,
  quotationHasNoQuotes,
  quoteExpired,
  quoteNotSelectable,
} from './quotation-errors.js';

export type QuotationStatus = 'requested' | 'quoted' | 'selected' | 'no_quote' | 'expired';
export type QuoteRanking = 'cheapest' | 'fastest' | 'balanced';

/** Snapshot of what is being shipped, taken when the quotation is requested. */
export interface QuotationRequest {
  destinationCep: string;
  weightGrams: number;
  lengthMm: number;
  widthMm: number;
  heightMm: number;
  declaredValueCents: number;
}

export interface QuoteFailure {
  code: string;
  message: string;
}

/** Beyond this there is no freight to quote, and prices would stop fitting what stores them. */
const MAX_PARCEL_WEIGHT_GRAMS = 30_000_000;
const MAX_PARCEL_SIDE_MM = 20_000;
/** What a PostgreSQL `integer` holds: the agreed price of a shipment is stored in one. */
const MAX_PRICE_CENTS = 2_147_483_647;

export function assertParcelWithinLimits(request: QuotationRequest): void {
  const { weightGrams, lengthMm, widthMm, heightMm } = request;
  if (
    weightGrams > MAX_PARCEL_WEIGHT_GRAMS ||
    Math.max(lengthMm, widthMm, heightMm) > MAX_PARCEL_SIDE_MM
  ) {
    throw parcelTooLarge();
  }
}

/** One carrier service's answer: a price and lead time, or a failure — never both. */
export interface Quote {
  id: string;
  carrierId: string;
  serviceCode: string;
  serviceName: string;
  priceCents: number | null;
  leadTimeBusinessDays: number | null;
  validUntil: Date | null;
  failure: QuoteFailure | null;
}

export interface RankedQuote {
  quote: Quote;
  /** Position among valid quotes; `null` for failed ones. */
  rank: number | null;
}

export interface QuotationProps {
  id: string;
  orderId: string;
  status: QuotationStatus;
  request: QuotationRequest;
  quotes: Quote[];
  selectedQuoteId: string | null;
  createdAt: Date;
  updatedAt: Date;
  /** Optimistic concurrency token: the stored version this object was read at. */
  version: number;
}

export interface RequestQuotationInput {
  id: string;
  orderId: string;
  request: QuotationRequest;
  quotes: Quote[];
  now: Date;
}

function invalid(path: string, message: string): never {
  throw new ApplicationError('validation', message, { details: [{ path, message }] });
}

const isPositiveInt = (value: number) => Number.isInteger(value) && value > 0;

function validateRequest(request: QuotationRequest): void {
  if (!/^\d{8}$/.test(request.destinationCep))
    invalid('request.destinationCep', 'Must be 8 digits');
  for (const field of ['weightGrams', 'lengthMm', 'widthMm', 'heightMm'] as const) {
    if (!isPositiveInt(request[field])) invalid(`request.${field}`, 'Must be a positive integer');
  }
  if (!Number.isInteger(request.declaredValueCents) || request.declaredValueCents < 0) {
    invalid('request.declaredValueCents', 'Must be an integer of centavos, zero or more');
  }
}

function isOffer(quote: Quote): boolean {
  return quote.failure === null;
}

function validateQuote(quote: Quote, index: number): void {
  const at = `quotes.${index}`;
  if (quote.failure !== null) {
    if (quote.priceCents !== null || quote.leadTimeBusinessDays !== null || quote.validUntil) {
      invalid(at, 'A failed quote carries no price, lead time or validity');
    }
    return;
  }
  if (
    quote.priceCents === null ||
    !Number.isInteger(quote.priceCents) ||
    quote.priceCents < 0 ||
    quote.priceCents > MAX_PRICE_CENTS
  ) {
    invalid(`${at}.priceCents`, `Must be an integer of centavos from 0 to ${MAX_PRICE_CENTS}`);
  }
  if (quote.leadTimeBusinessDays === null || !isPositiveInt(quote.leadTimeBusinessDays)) {
    invalid(`${at}.leadTimeBusinessDays`, 'Must be a positive integer');
  }
  if (quote.validUntil === null) invalid(`${at}.validUntil`, 'A valid quote needs a validity');
}

const byId = (a: Quote, b: Quote) => a.id.localeCompare(b.id);

/** Orders valid quotes by the criterion; failed quotes follow, unranked. */
export function rankQuotes(quotes: readonly Quote[], ranking: QuoteRanking): RankedQuote[] {
  const offers = quotes.filter(isOffer);
  const price = (q: Quote) => q.priceCents as number;
  const days = (q: Quote) => q.leadTimeBusinessDays as number;

  const minPrice = Math.max(1, Math.min(...offers.map(price)));
  const minDays = Math.min(...offers.map(days));
  const balanced = (q: Quote) => price(q) / minPrice + days(q) / minDays;

  const compare: Record<QuoteRanking, (a: Quote, b: Quote) => number> = {
    cheapest: (a, b) => price(a) - price(b) || days(a) - days(b),
    fastest: (a, b) => days(a) - days(b) || price(a) - price(b),
    balanced: (a, b) => balanced(a) - balanced(b) || price(a) - price(b),
  };

  const ranked = offers
    .sort((a, b) => compare[ranking](a, b) || byId(a, b))
    .map((quote, index) => ({ quote, rank: index + 1 }));
  const failed = quotes
    .filter((quote) => !isOffer(quote))
    .sort(byId)
    .map((quote) => ({ quote, rank: null }));
  return [...ranked, ...failed];
}

/**
 * One request for freight prices and the quotes returned for it. It never reads order data again:
 * everything it needs is in the request snapshot (selection only checks the order's status). Quotes are immutable; the only change after
 * creation is selecting one (once) or expiring.
 */
export class Quotation {
  private constructor(private props: QuotationProps) {}

  /** Records the answers to a request. `quoted` if any quote is valid, otherwise `no_quote`. */
  static request(input: RequestQuotationInput): Quotation {
    validateRequest(input.request);
    assertParcelWithinLimits(input.request);
    input.quotes.forEach(validateQuote);
    const hasOffer = input.quotes.some(isOffer);
    return new Quotation({
      id: input.id,
      orderId: input.orderId,
      status: hasOffer ? 'quoted' : 'no_quote',
      request: { ...input.request },
      quotes: input.quotes.map((quote) => ({ ...quote })),
      selectedQuoteId: null,
      createdAt: input.now,
      updatedAt: input.now,
      version: 1,
    });
  }

  /** Rebuilds a quotation from stored data. Stored values were validated when they were written. */
  static restore(props: QuotationProps): Quotation {
    return new Quotation({
      ...props,
      request: { ...props.request },
      quotes: props.quotes.map((quote) => ({ ...quote })),
    });
  }

  /**
   * Marks a `quoted` quotation `expired` once none of its valid quotes can still be selected.
   * `updatedAt` becomes the instant it expired, so it is the same whenever this is evaluated.
   */
  expireIfDue(now: Date): boolean {
    if (this.props.status !== 'quoted') return false;
    const validUntil = this.props.quotes
      .filter(isOffer)
      .map((quote) => (quote.validUntil as Date).getTime());
    const expiredAt = new Date(Math.max(...validUntil));
    if (expiredAt > now) return false;
    this.props = { ...this.props, status: 'expired', updatedAt: expiredAt };
    return true;
  }

  select(quoteId: string, now: Date): void {
    const quote = this.props.quotes.find((candidate) => candidate.id === quoteId);
    if (!quote) throw new NotFoundError('Quote', quoteId);
    if (this.props.status === 'selected') throw quotationAlreadySelected();
    if (this.props.status === 'no_quote') throw quotationHasNoQuotes();
    if (this.props.status === 'expired') throw quoteExpired();
    if (!isOffer(quote)) throw quoteNotSelectable();
    if ((quote.validUntil as Date) <= now) throw quoteExpired();
    this.props = { ...this.props, status: 'selected', selectedQuoteId: quote.id, updatedAt: now };
  }

  ranked(ranking: QuoteRanking): RankedQuote[] {
    return rankQuotes(this.props.quotes, ranking);
  }

  get id(): string {
    return this.props.id;
  }
  get orderId(): string {
    return this.props.orderId;
  }
  get status(): QuotationStatus {
    return this.props.status;
  }
  get selectedQuoteId(): string | null {
    return this.props.selectedQuoteId;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }
  get updatedAt(): Date {
    return this.props.updatedAt;
  }
  get request(): QuotationRequest {
    return { ...this.props.request };
  }

  /** Called by the repository once the changes are stored. */
  markSaved(): void {
    this.props = { ...this.props, version: this.props.version + 1 };
  }

  snapshot(): QuotationProps {
    return Quotation.restore(this.props).props;
  }
}
