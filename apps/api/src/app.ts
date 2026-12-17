import cors from '@fastify/cors';
import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { AppDependencies } from './app-dependencies.js';
import { createAuthenticator, registerModules } from './modules/index.js';
import { registerAuthentication } from './shared/http/authentication.js';
import { errorHandler, notFoundHandler } from './shared/http/error-handler.js';
import { registerOpenApi } from './shared/http/openapi.js';
import { registerRateLimit } from './shared/http/rate-limit.js';
import { rejectUnstorableText } from './shared/http/reject-unstorable-text.js';
import { requireJsonContentType } from './shared/http/require-json-content-type.js';
import { generateRequestId, REQUEST_ID_HEADER } from './shared/http/request-id.js';
import type { AppInstance } from './shared/http/types.js';
import { buildLoggerOptions } from './shared/logging/logger.js';

/** Fastify's typings do not accept a hop count directly; the equivalent trust function does. */
function toFastifyTrustProxy(
  trustProxy: AppDependencies['config']['trustProxy'],
): boolean | string[] | ((address: string, hop: number) => boolean) {
  return typeof trustProxy === 'number' ? (_address, hop) => hop < trustProxy : trustProxy;
}

/** Builds a fully configured Fastify instance without starting to listen. */
export async function buildApp(deps: AppDependencies): Promise<AppInstance> {
  const app = Fastify({
    logger: buildLoggerOptions(deps.config.log),
    genReqId: generateRequestId,
    trustProxy: toFastifyTrustProxy(deps.config.trustProxy),
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);

  app.addHook('onRequest', async (request, reply) => {
    reply.header(REQUEST_ID_HEADER, request.id);
  });
  app.addHook('onRequest', requireJsonContentType);
  app.addHook('preValidation', rejectUnstorableText);

  await app.register(cors, {
    origin: deps.config.cors.origins,
    exposedHeaders: [REQUEST_ID_HEADER],
  });

  if (deps.config.rateLimit.enabled) {
    await registerRateLimit(app, deps.config.rateLimit);
  }

  // Before any route, so that every route inherits it.
  registerAuthentication(app, createAuthenticator(deps), {
    publicDocs: deps.config.env !== 'production',
  });

  if (deps.config.openapi.enabled) {
    await registerOpenApi(app, deps.config);
  }

  await registerModules(app, deps);

  return app;
}
