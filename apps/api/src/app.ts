import cors from '@fastify/cors';
import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { AppDependencies } from './app-dependencies.js';
import { registerModules } from './modules/index.js';
import { errorHandler, notFoundHandler } from './shared/http/error-handler.js';
import { registerOpenApi } from './shared/http/openapi.js';
import { generateRequestId, REQUEST_ID_HEADER } from './shared/http/request-id.js';
import type { AppInstance } from './shared/http/types.js';
import { buildLoggerOptions } from './shared/logging/logger.js';

/** Builds a fully configured Fastify instance without starting to listen. */
export async function buildApp(deps: AppDependencies): Promise<AppInstance> {
  const app = Fastify({
    logger: buildLoggerOptions(deps.config.log),
    genReqId: generateRequestId,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);

  app.addHook('onRequest', async (request, reply) => {
    reply.header(REQUEST_ID_HEADER, request.id);
  });

  await app.register(cors, {
    origin: deps.config.cors.origins,
    exposedHeaders: [REQUEST_ID_HEADER],
  });

  if (deps.config.openapi.enabled) {
    await registerOpenApi(app, deps.config);
  }

  await registerModules(app, deps);

  return app;
}
