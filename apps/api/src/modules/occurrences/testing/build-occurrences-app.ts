import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { errorHandler, notFoundHandler } from '../../../shared/http/error-handler.js';
import type { AppInstance } from '../../../shared/http/types.js';
import { occurrencesModule } from '../index.js';
import { InMemoryOccurrenceRepository } from './in-memory-occurrence-repository.js';
import { fakeNeighbours } from './occurrence-fixtures.js';

/** Mounts only the Occurrences module, with fakes for the public APIs of Shipments and Tracking. */
export async function buildOccurrencesApp(): Promise<AppInstance> {
  const app = Fastify().withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);

  await app.register(occurrencesModule, {
    db: {} as never,
    repository: new InMemoryOccurrenceRepository(),
    ...fakeNeighbours(),
  });
  return app;
}
