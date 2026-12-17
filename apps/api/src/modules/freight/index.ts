import { requirePermission } from '../../shared/application/authorization.js';
import type { CallerContext } from '../../shared/application/caller-context.js';
import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Database } from '../../shared/database/database.js';
import type { CarriersApi } from '../carriers/index.js';
import type { OrdersApi } from '../orders/index.js';
import { makeQuotationUseCases } from './application/quotation-use-cases.js';
import type { QuotationRepository } from './domain/quotation.repository.js';
import type { CarrierQuoteProvider } from './domain/quote-provider.js';
import { quotationsRoutes } from './http/quotations.routes.js';
import { createDrizzleQuotationRepository } from './infrastructure/persistence/drizzle-quotation.repository.js';
import { createMockQuoteProvider } from './infrastructure/providers/mock-quote-provider.js';

const DEFAULT_PROVIDER_TIMEOUT_MS = 5000;

/** The quote chosen for a quotation. A copy, never the domain entity. */
export interface SelectedQuote {
  quoteId: string;
  carrierId: string;
  serviceCode: string;
  serviceName: string;
  priceCents: number;
  leadTimeBusinessDays: number;
  validUntil: Date;
}

/** What other modules may know about a quotation: its order, parcel snapshot and chosen quote. */
export interface QuotationSummary {
  id: string;
  orderId: string;
  status: 'requested' | 'quoted' | 'selected' | 'no_quote' | 'expired';
  request: {
    destinationCep: string;
    weightGrams: number;
    lengthMm: number;
    widthMm: number;
    heightMm: number;
    declaredValueCents: number;
  };
  /** `null` until a quote is selected. */
  selectedQuote: SelectedQuote | null;
}

/** Public API for in-process use by other modules (Shipments). */
export interface FreightApi {
  /** Resolves a quotation by id, or `null` when it does not exist. */
  findQuotation(caller: CallerContext, id: string): Promise<QuotationSummary | null>;
}

export function createFreightApi(options: {
  db: Database;
  repository?: QuotationRepository;
  /** Replaces the system clock in tests. */
  now?: () => Date;
}): FreightApi {
  const quotations = options.repository ?? createDrizzleQuotationRepository(options.db);
  const now = options.now ?? (() => new Date());
  return {
    async findQuotation(caller, id) {
      requirePermission(caller, 'freight:read');
      const quotation = await quotations.findById(id);
      if (!quotation) return null;
      quotation.expireIfDue(now());
      const { quotes, selectedQuoteId, request, status } = quotation.snapshot();
      const chosen = quotes.find((quote) => quote.id === selectedQuoteId);
      return {
        id: quotation.id,
        orderId: quotation.orderId,
        status,
        request,
        selectedQuote: chosen
          ? {
              quoteId: chosen.id,
              carrierId: chosen.carrierId,
              serviceCode: chosen.serviceCode,
              serviceName: chosen.serviceName,
              priceCents: chosen.priceCents as number,
              leadTimeBusinessDays: chosen.leadTimeBusinessDays as number,
              validUntil: chosen.validUntil as Date,
            }
          : null,
      };
    },
  };
}

export interface FreightModuleOptions {
  db: Database;
  /** Other modules, consumed only through their public APIs. */
  orders: Pick<OrdersApi, 'findOrder'>;
  carriers: Pick<CarriersApi, 'listActiveCarriers'>;
  /** Replaces the PostgreSQL adapter. Used by tests to avoid I/O. */
  repository?: QuotationRepository;
  /** Replaces the deterministic mock provider. */
  provider?: CarrierQuoteProvider;
  providerTimeoutMs?: number;
}

/** Module entry point: wires the module's dependencies and mounts its HTTP adapter. */
export const freightModule: FastifyPluginAsyncZod<FreightModuleOptions> = async (app, options) => {
  const useCases = makeQuotationUseCases({
    quotations: options.repository ?? createDrizzleQuotationRepository(options.db),
    orders: options.orders,
    carriers: options.carriers,
    provider: options.provider ?? createMockQuoteProvider(),
    providerTimeoutMs: options.providerTimeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS,
    newId: randomUUID,
    now: () => new Date(),
  });
  await app.register(quotationsRoutes, { useCases });
};

export type { QuotationRepository } from './domain/quotation.repository.js';
export type { CarrierQuoteProvider } from './domain/quote-provider.js';
