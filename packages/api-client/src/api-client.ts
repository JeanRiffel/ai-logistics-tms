import {
  CarrierSchema,
  HealthCheckResponseSchema,
  ListCarriersResponseSchema,
  type CreateCarrierRequest,
  type UpdateCarrierRequest,
} from '@tms/shared';
import { createHttpClient, type HttpClientOptions } from './http-client.js';
import { pathSegment } from './path-segment.js';

export type ApiClientOptions = HttpClientOptions;

/** Query of `GET /api/v1/carriers`. The API applies its own defaults to what is omitted. */
export interface ListCarriersParams {
  active?: boolean | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
}

const CARRIERS = '/api/v1/carriers';

/**
 * Entry point for consumers. Resources are grouped by API module (e.g. `client.carriers.list()`);
 * each is added with the first screen that needs it.
 */
export function createApiClient(options: ApiClientOptions) {
  const http = createHttpClient(options);
  const withSignal = (signal: AbortSignal | undefined) => (signal ? { signal } : {});

  return {
    carriers: {
      list: ({ active, limit, offset }: ListCarriersParams = {}, signal?: AbortSignal) =>
        http.request('GET', CARRIERS, ListCarriersResponseSchema, {
          query: { active, limit, offset },
          ...withSignal(signal),
        }),
      get: (id: string, signal?: AbortSignal) =>
        http.request('GET', `${CARRIERS}/${pathSegment(id)}`, CarrierSchema, withSignal(signal)),
      create: (body: CreateCarrierRequest, signal?: AbortSignal) =>
        http.request('POST', CARRIERS, CarrierSchema, { body, ...withSignal(signal) }),
      update: (id: string, body: UpdateCarrierRequest, signal?: AbortSignal) =>
        http.request('PATCH', `${CARRIERS}/${pathSegment(id)}`, CarrierSchema, {
          body,
          ...withSignal(signal),
        }),
    },
    health: {
      /** Returns the health report. A degraded API answers `503` but still returns the report. */
      check: (signal?: AbortSignal) =>
        http.request('GET', '/health', HealthCheckResponseSchema, {
          acceptStatuses: [503],
          ...withSignal(signal),
        }),
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
