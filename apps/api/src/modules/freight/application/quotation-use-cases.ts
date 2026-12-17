import type { CallerContext } from '../../../shared/application/caller-context.js';
import { requirePermission } from '../../../shared/application/authorization.js';
import {
  ConcurrentModificationError,
  NotFoundError,
} from '../../../shared/errors/application-error.js';
import type { CarriersApi } from '../../carriers/index.js';
import type { OrdersApi, OrderSummary } from '../../orders/index.js';
import { orderNotQuotable } from '../domain/quotation-errors.js';
import {
  assertParcelWithinLimits,
  Quotation,
  type Quote,
  type QuotationRequest,
} from '../domain/quotation.js';
import type {
  ListQuotationsCriteria,
  QuotationPage,
  QuotationRepository,
} from '../domain/quotation.repository.js';
import {
  QuoteProviderError,
  type CarrierQuoteProvider,
  type ServiceOffer,
} from '../domain/quote-provider.js';

export interface QuotationUseCaseDeps {
  quotations: QuotationRepository;
  orders: Pick<OrdersApi, 'findOrder'>;
  carriers: Pick<CarriersApi, 'listActiveCarriers'>;
  provider: CarrierQuoteProvider;
  /** How long one carrier may take before its quote is recorded as a timeout failure. */
  providerTimeoutMs: number;
  newId: () => string;
  now: () => Date;
}

/** The parcel to quote: all items packed together (weight summed, footprint of the largest, stacked). */
function toRequest(order: OrderSummary): QuotationRequest {
  const parcel = { weightGrams: 0, lengthMm: 0, widthMm: 0, heightMm: 0 };
  for (const item of order.items) {
    if (
      item.weightGrams === null ||
      item.lengthMm === null ||
      item.widthMm === null ||
      item.heightMm === null
    ) {
      throw orderNotQuotable('pending_data');
    }
    parcel.weightGrams += item.weightGrams * item.quantity;
    parcel.lengthMm = Math.max(parcel.lengthMm, item.lengthMm);
    parcel.widthMm = Math.max(parcel.widthMm, item.widthMm);
    parcel.heightMm += item.heightMm * item.quantity;
  }
  return {
    ...parcel,
    destinationCep: order.deliveryAddress.cep,
    declaredValueCents: order.declaredValueCents,
  };
}

function toQuote(carrierId: string, offer: ServiceOffer, newId: () => string): Quote {
  const base = {
    id: newId(),
    carrierId,
    serviceCode: offer.serviceCode,
    serviceName: offer.serviceName,
  };
  return 'failure' in offer
    ? {
        ...base,
        priceCents: null,
        leadTimeBusinessDays: null,
        validUntil: null,
        failure: offer.failure,
      }
    : {
        ...base,
        priceCents: offer.priceCents,
        leadTimeBusinessDays: offer.leadTimeBusinessDays,
        validUntil: offer.validUntil,
        failure: null,
      };
}

export function makeRequestQuotation(deps: QuotationUseCaseDeps) {
  const { quotations, orders, carriers, provider, providerTimeoutMs, newId, now } = deps;

  /** Never throws: any provider problem becomes a failed quote for that carrier. */
  async function askCarrier(
    carrierId: string,
    request: QuotationRequest,
    at: Date,
  ): Promise<Quote[]> {
    const signal = AbortSignal.timeout(providerTimeoutMs);
    const timedOut = new Promise<never>((_, reject) => {
      signal.addEventListener(
        'abort',
        () =>
          reject(new QuoteProviderError('PROVIDER_TIMEOUT', 'The carrier took too long to answer')),
        { once: true },
      );
    });
    try {
      const offers = await Promise.race([
        provider.quote({ carrierId, request, now: at }, signal),
        timedOut,
      ]);
      return offers.map((offer) => toQuote(carrierId, offer, newId));
    } catch (error) {
      const failure =
        error instanceof QuoteProviderError
          ? { code: error.code, message: error.message }
          : { code: 'PROVIDER_ERROR', message: 'The carrier could not be queried' };
      return [
        toQuote(carrierId, { serviceCode: 'all', serviceName: 'All services', failure }, newId),
      ];
    }
  }

  return async (caller: CallerContext, command: { orderId: string }): Promise<Quotation> => {
    requirePermission(caller, 'freight:write');
    const order = await orders.findOrder(caller, command.orderId);
    if (!order) throw new NotFoundError('Order', command.orderId);
    if (order.status !== 'ready_to_ship') throw orderNotQuotable(order.status);

    const request = toRequest(order);
    // Before asking the carriers, which price whatever they are given.
    assertParcelWithinLimits(request);
    const at = now();
    const activeCarriers = await carriers.listActiveCarriers(caller);
    const answers = await Promise.all(activeCarriers.map((c) => askCarrier(c.id, request, at)));

    const quotation = Quotation.request({
      id: newId(),
      orderId: order.id,
      request,
      quotes: answers.flat(),
      now: at,
    });
    await quotations.add(quotation);
    return quotation;
  };
}

async function findQuotationOrFail(
  quotations: QuotationRepository,
  id: string,
): Promise<Quotation> {
  const quotation = await quotations.findById(id);
  if (!quotation) throw new NotFoundError('Quotation', id);
  return quotation;
}

/** Reads never write: expiry is applied to the answer only. */
export function makeGetQuotation({ quotations, now }: QuotationUseCaseDeps) {
  return async (caller: CallerContext, id: string): Promise<Quotation> => {
    requirePermission(caller, 'freight:read');
    const quotation = await findQuotationOrFail(quotations, id);
    quotation.expireIfDue(now());
    return quotation;
  };
}

export function makeListQuotations({ quotations, now }: QuotationUseCaseDeps) {
  return async (
    caller: CallerContext,
    criteria: ListQuotationsCriteria,
  ): Promise<QuotationPage> => {
    requirePermission(caller, 'freight:read');
    // One instant for the filter and the statuses returned, so they cannot disagree.
    const at = now();
    const page = await quotations.list(criteria, at);
    page.items.forEach((quotation) => quotation.expireIfDue(at));
    return page;
  };
}

/**
 * Selects a quote while it is valid and its order is still `ready_to_ship`. This is the only place
 * that stores expiry. The order may still change right after the check; creating the shipment holds
 * it (ADR-006).
 */
export function makeSelectQuote({ quotations, orders, now }: QuotationUseCaseDeps) {
  return async (
    caller: CallerContext,
    command: { quotationId: string; quoteId: string },
  ): Promise<Quotation> => {
    requirePermission(caller, 'freight:write');
    const at = now();
    let quotation = await findQuotationOrFail(quotations, command.quotationId);

    if (quotation.expireIfDue(at)) {
      try {
        await quotations.save(quotation);
      } catch (error) {
        if (!(error instanceof ConcurrentModificationError)) throw error;
        // Someone selected or expired it first: `select` below refuses according to what is stored.
        quotation = await findQuotationOrFail(quotations, command.quotationId);
        quotation.expireIfDue(at);
      }
    }
    quotation.select(command.quoteId, at);

    const order = await orders.findOrder(caller, quotation.orderId);
    if (!order) throw new NotFoundError('Order', quotation.orderId);
    if (order.status !== 'ready_to_ship') throw orderNotQuotable(order.status);

    await quotations.save(quotation);
    return quotation;
  };
}

export type QuotationUseCases = {
  requestQuotation: ReturnType<typeof makeRequestQuotation>;
  getQuotation: ReturnType<typeof makeGetQuotation>;
  listQuotations: ReturnType<typeof makeListQuotations>;
  selectQuote: ReturnType<typeof makeSelectQuote>;
};

export function makeQuotationUseCases(deps: QuotationUseCaseDeps): QuotationUseCases {
  return {
    requestQuotation: makeRequestQuotation(deps),
    getQuotation: makeGetQuotation(deps),
    listQuotations: makeListQuotations(deps),
    selectQuote: makeSelectQuote(deps),
  };
}
