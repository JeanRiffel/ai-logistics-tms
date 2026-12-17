import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { CALLER } from '../../../testing/callers.js';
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

  // Stands in for the authentication hook of the whole application.
  app.addHook('onRequest', async (request) => {
    request.caller = CALLER;
  });

  await app.register(occurrencesModule, {
    db: {} as never,
    repository: new InMemoryOccurrenceRepository(),
    ...fakeNeighbours(),
  });
  return app;
}
