import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { makeCheckHealth, type DatabaseProbe } from './application/check-health.js';
import { healthRoutes } from './http/health.routes.js';

export interface HealthModuleOptions {
  database: DatabaseProbe;
  version: string;
  exposeDetails: boolean;
}

/** Module entry point: wires the module's dependencies and mounts its HTTP adapter. */
export const healthModule: FastifyPluginAsyncZod<HealthModuleOptions> = async (app, options) => {
  const checkHealth = makeCheckHealth({ database: options.database, version: options.version });
  await app.register(healthRoutes, { checkHealth, exposeDetails: options.exposeDetails });
};
