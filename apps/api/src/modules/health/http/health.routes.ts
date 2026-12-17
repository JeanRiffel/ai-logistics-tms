import { HealthCheckResponseSchema, type HealthCheckResponse } from '@tms/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { CheckHealth, HealthReport } from '../application/check-health.js';

export interface HealthRoutesOptions {
  checkHealth: CheckHealth;
  /** Whether the response includes the version and uptime. Off in production. */
  exposeDetails: boolean;
}

/** Thin HTTP adapter: translate HTTP <-> use case, no logic of its own. */
export const healthRoutes: FastifyPluginAsyncZod<HealthRoutesOptions> = async (app, options) => {
  app.get(
    '/health',
    {
      // Probes hit this endpoint constantly; only log it when something goes wrong.
      logLevel: 'warn',
      // Probes must never be throttled: a 429 would make an orchestrator restart a healthy API.
      config: { rateLimit: false },
      schema: {
        security: [],
        tags: ['Health'],
        summary: 'Service health',
        description:
          'Returns `200` when all dependencies are up, `503` when degraded. ' +
          '`version` and `uptimeSeconds` are omitted in production.',
        response: {
          200: HealthCheckResponseSchema,
          503: HealthCheckResponseSchema,
        },
      },
    },
    async (_request, reply) => {
      const report = await options.checkHealth();
      return reply
        .status(report.status === 'ok' ? 200 : 503)
        .send(toResponse(report, options.exposeDetails));
    },
  );
};

function toResponse(report: HealthReport, exposeDetails: boolean): HealthCheckResponse {
  return {
    status: report.status,
    ...(exposeDetails && { version: report.version, uptimeSeconds: report.uptimeSeconds }),
    timestamp: report.checkedAt.toISOString(),
    checks: { database: report.dependencies.database },
  };
}
