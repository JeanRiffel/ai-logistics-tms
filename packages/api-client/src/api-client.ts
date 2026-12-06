import {
  CarrierSchema,
  HealthCheckResponseSchema,
  ListCarriersResponseSchema,
  ListOrdersResponseSchema,
  ListQuotationsResponseSchema,
  ListShipmentsResponseSchema,
  OrderSchema,
  QuotationSchema,
  ShipmentSchema,
  TrackingTimelineSchema,
  type CreateCarrierRequest,
  type CreateOrderRequest,
  type CreateQuotationRequest,
  type CreateShipmentRequest,
  type DispatchShipmentRequest,
  type Order,
  type Quotation,
  type QuoteRanking,
  type SelectQuoteRequest,
  type Shipment,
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

/** Query of `GET /api/v1/orders`. */
export interface ListOrdersParams {
  status?: Order['status'] | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
}

/** Query of `GET /api/v1/quotations`. */
export interface ListQuotationsParams {
  orderId?: string | undefined;
  status?: Quotation['status'] | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
}

/** Query of `GET /api/v1/shipments`. */
export interface ListShipmentsParams {
  orderId?: string | undefined;
  status?: Shipment['status'] | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
}

const CARRIERS = '/api/v1/carriers';
const ORDERS = '/api/v1/orders';
const QUOTATIONS = '/api/v1/quotations';
const SHIPMENTS = '/api/v1/shipments';

/**
 * Entry point for consumers. Resources are grouped by API module (e.g. `client.carriers.list()`);
 * each is added with the first screen that needs it.
 */
export function createApiClient(options: ApiClientOptions) {
  const http = createHttpClient(options);
  const withSignal = (signal: AbortSignal | undefined) => (signal ? { signal } : {});

  return {
    orders: {
      list: ({ status, limit, offset }: ListOrdersParams = {}, signal?: AbortSignal) =>
        http.request('GET', ORDERS, ListOrdersResponseSchema, {
          query: { status, limit, offset },
          ...withSignal(signal),
        }),
      get: (id: string, signal?: AbortSignal) =>
        http.request('GET', `${ORDERS}/${pathSegment(id)}`, OrderSchema, withSignal(signal)),
      create: (body: CreateOrderRequest, signal?: AbortSignal) =>
        http.request('POST', ORDERS, OrderSchema, { body, ...withSignal(signal) }),
    },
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
    quotations: {
      list: ({ orderId, status, limit, offset }: ListQuotationsParams = {}, signal?: AbortSignal) =>
        http.request('GET', QUOTATIONS, ListQuotationsResponseSchema, {
          query: { orderId, status, limit, offset },
          ...withSignal(signal),
        }),
      get: (id: string, { rankBy }: { rankBy?: QuoteRanking } = {}, signal?: AbortSignal) =>
        http.request('GET', `${QUOTATIONS}/${pathSegment(id)}`, QuotationSchema, {
          query: { rankBy },
          ...withSignal(signal),
        }),
      create: (body: CreateQuotationRequest, signal?: AbortSignal) =>
        http.request('POST', QUOTATIONS, QuotationSchema, { body, ...withSignal(signal) }),
      select: (id: string, body: SelectQuoteRequest, signal?: AbortSignal) =>
        http.request('POST', `${QUOTATIONS}/${pathSegment(id)}/select`, QuotationSchema, {
          body,
          ...withSignal(signal),
        }),
    },
    shipments: {
      list: ({ orderId, status, limit, offset }: ListShipmentsParams = {}, signal?: AbortSignal) =>
        http.request('GET', SHIPMENTS, ListShipmentsResponseSchema, {
          query: { orderId, status, limit, offset },
          ...withSignal(signal),
        }),
      get: (id: string, signal?: AbortSignal) =>
        http.request('GET', `${SHIPMENTS}/${pathSegment(id)}`, ShipmentSchema, withSignal(signal)),
      create: (body: CreateShipmentRequest, signal?: AbortSignal) =>
        http.request('POST', SHIPMENTS, ShipmentSchema, { body, ...withSignal(signal) }),
      dispatch: (id: string, body: DispatchShipmentRequest, signal?: AbortSignal) =>
        http.request('POST', `${SHIPMENTS}/${pathSegment(id)}/dispatch`, ShipmentSchema, {
          body,
          ...withSignal(signal),
        }),
    },
    tracking: {
      /** Events oldest first, as the API orders them. Ingestion is not exposed to the web app. */
      timeline: (shipmentId: string, signal?: AbortSignal) =>
        http.request(
          'GET',
          `${SHIPMENTS}/${pathSegment(shipmentId)}/tracking`,
          TrackingTimelineSchema,
          withSignal(signal),
        ),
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
