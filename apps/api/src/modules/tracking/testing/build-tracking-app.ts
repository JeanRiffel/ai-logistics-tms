import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { errorHandler, notFoundHandler } from '../../../shared/http/error-handler.js';
import type { AppInstance } from '../../../shared/http/types.js';
import { trackingModule } from '../index.js';
import { InMemoryTrackingEventRepository } from './in-memory-tracking-event-repository.js';
import { carrierSummary, type FakeShipments } from './tracking-fixtures.js';

/** Mounts only the Tracking module, with fakes for the public APIs of Shipments and Carriers. */
export async function buildTrackingApp(shipments: FakeShipments): Promise<AppInstance> {
  const app = Fastify().withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);

  const carrier = carrierSummary();
  await app.register(trackingModule, {
    db: {} as never,
    repository: new InMemoryTrackingEventRepository(),
    shipments,
    carriers: { findCarrier: (id) => Promise.resolve(id === carrier.id ? carrier : null) },
  });
  return app;
}
