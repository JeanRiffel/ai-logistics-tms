import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { errorHandler, notFoundHandler } from '../../../shared/http/error-handler.js';
import type { AppInstance } from '../../../shared/http/types.js';
import type { CarrierSummary } from '../../carriers/index.js';
import type { OrderSummary } from '../../orders/index.js';
import { freightModule } from '../index.js';
import { InMemoryQuotationRepository } from './in-memory-quotation-repository.js';

/**
 * Mounts only the Freight module, with fakes for the public APIs of Orders and Carriers, so its
 * HTTP tests do not depend on the internals of other modules.
 */
export async function buildFreightApp(fakes: {
  orders: Map<string, OrderSummary>;
  carriers: CarrierSummary[];
}): Promise<AppInstance> {
  const app = Fastify().withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);

  await app.register(freightModule, {
    db: {} as never,
    repository: new InMemoryQuotationRepository(),
    orders: { findOrder: (id) => Promise.resolve(fakes.orders.get(id) ?? null) },
    carriers: {
      listActiveCarriers: () => Promise.resolve(fakes.carriers.filter((c) => c.active)),
    },
  });
  return app;
}
