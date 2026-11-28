import { HealthCheckResponseSchema } from '@tms/shared';
import { createHttpClient, type HttpClientOptions } from './http-client.js';

export type ApiClientOptions = HttpClientOptions;

/**
 * Entry point for consumers. Resources are grouped by API module
 * (e.g. `client.orders.list()` once the Orders module exists).
 */
export function createApiClient(options: ApiClientOptions) {
  const http = createHttpClient(options);

  return {
    health: {
      /** Returns the health report. A degraded API answers `503` but still returns the report. */
      check: (signal?: AbortSignal) =>
        http.request('GET', '/health', HealthCheckResponseSchema, {
          acceptStatuses: [503],
          ...(signal ? { signal } : {}),
        }),
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
