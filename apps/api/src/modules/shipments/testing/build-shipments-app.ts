import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { errorHandler, notFoundHandler } from '../../../shared/http/error-handler.js';
import type { AppInstance } from '../../../shared/http/types.js';
import type { CarrierSummary } from '../../carriers/index.js';
import type { QuotationSummary } from '../../freight/index.js';
import type { OrderSummary } from '../../orders/index.js';
import { runImmediately } from '../../../testing/immediate-transaction.js';
import { shipmentsModule } from '../index.js';
import { InMemoryShipmentRepository } from './in-memory-shipment-repository.js';

export interface ShipmentsFakes {
  orders: Map<string, OrderSummary>;
  carriers: Map<string, CarrierSummary>;
  quotations: Map<string, QuotationSummary>;
  /** Order ids Orders was told shipped. */
  shippedOrders: string[];
  /** Runs inside the next order lookup, to make something happen in the middle of a request. */
  duringFindOrder?: (() => Promise<unknown>) | undefined;
}

/**
 * Mounts only the Shipments module, with fakes for the public APIs of Orders, Carriers and
 * Freight, so its HTTP tests do not depend on the internals of other modules.
 */
export async function buildShipmentsApp(
  fakes: ShipmentsFakes,
  repository = new InMemoryShipmentRepository(),
): Promise<AppInstance> {
  const app = Fastify().withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);

  await app.register(shipmentsModule, {
    db: {} as never,
    repository,
    runInTransaction: runImmediately,
    orders: {
      findOrder: async (id) => {
        const during = fakes.duringFindOrder;
        fakes.duringFindOrder = undefined;
        await during?.();
        return fakes.orders.get(id) ?? null;
      },
      holdForShipment: () => Promise.resolve(),
      markShipped: (id) => {
        fakes.shippedOrders.push(id);
        return Promise.resolve();
      },
    },
    carriers: { findCarrier: (id) => Promise.resolve(fakes.carriers.get(id) ?? null) },
    freight: { findQuotation: (id) => Promise.resolve(fakes.quotations.get(id) ?? null) },
  });
  return app;
}
