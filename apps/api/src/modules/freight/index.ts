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
