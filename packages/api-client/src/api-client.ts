import {
  CarrierSchema,
  HealthCheckResponseSchema,
  ListCarriersResponseSchema,
  ListOrdersResponseSchema,
  ListQuotationsResponseSchema,
  ListOccurrencesResponseSchema,
  ListShipmentsResponseSchema,
  OccurrenceSchema,
  OccurrencesSummarySchema,
  OrderSchema,
  OrdersSummarySchema,
  QuotationSchema,
  ShipmentSchema,
  ShipmentsSummarySchema,
  SignInResponseSchema,
  CurrentSessionResponseSchema,
  SignOutResponseSchema,
  TrackingTimelineSchema,
  type AddOccurrenceNoteRequest,
  type AssignOccurrenceRequest,
  type CloseOccurrenceRequest,
  type CreateCarrierRequest,
  type CreateOrderRequest,
  type CreateQuotationRequest,
  type CreateShipmentRequest,
  type DispatchShipmentRequest,
  type OccurrenceSummary,
  type OpenOccurrenceRequest,
  type Order,
  type PeriodQuery,
  type Quotation,
  type QuoteRanking,
  type ReopenOccurrenceRequest,
  type ResolveOccurrenceRequest,
  type SelectQuoteRequest,
  type Shipment,
  type SignInRequest,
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

/** Query of `GET /api/v1/occurrences`. `assignee` matches the whole name exactly. */
export interface ListOccurrencesParams {
  shipmentId?: string | undefined;
  status?: OccurrenceSummary['status'] | undefined;
  type?: OccurrenceSummary['type'] | undefined;
  severity?: OccurrenceSummary['severity'] | undefined;
  assignee?: string | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
}

const CARRIERS = '/api/v1/carriers';
const AUTH = '/api/v1/auth';
const ORDERS = '/api/v1/orders';
const QUOTATIONS = '/api/v1/quotations';
const SHIPMENTS = '/api/v1/shipments';
const OCCURRENCES = '/api/v1/occurrences';

/**
 * Entry point for consumers. Resources are grouped by API module (e.g. `client.carriers.list()`);
 * each is added with the first screen that needs it.
 */
export function createApiClient(options: ApiClientOptions) {
  const http = createHttpClient(options);
  const withSignal = (signal: AbortSignal | undefined) => (signal ? { signal } : {});
  /** `POST /occurrences/:id/<step>`: every handling step answers with the whole occurrence. */
  const occurrenceStep = (id: string, step: string, body: object, signal?: AbortSignal) =>
    http.request('POST', `${OCCURRENCES}/${pathSegment(id)}/${step}`, OccurrenceSchema, {
      body,
      ...withSignal(signal),
    });

  return {
    auth: {
      signIn: (body: SignInRequest, signal?: AbortSignal) =>
        http.request('POST', `${AUTH}/sessions`, SignInResponseSchema, {
          body,
          ...withSignal(signal),
        }),
      /** Who the `Authorization` header this client sends stands for. */
      session: (signal?: AbortSignal) =>
        http.request('GET', `${AUTH}/session`, CurrentSessionResponseSchema, withSignal(signal)),
      /** Ends the session of the `Authorization` header this client sends. */
      signOut: (signal?: AbortSignal) =>
        http.request('POST', `${AUTH}/sessions/end`, SignOutResponseSchema, {
          body: {},
          ...withSignal(signal),
        }),
    },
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
      /** Cancels an order that has not shipped, with its open shipment if it has one. */
      cancel: (id: string, signal?: AbortSignal) =>
        http.request('POST', `${ORDERS}/${pathSegment(id)}/cancel`, OrderSchema, {
          body: {},
          ...withSignal(signal),
        }),
      /** Counts by status, and orders received in `[from, to)` (instants with an offset). */
      summary: ({ from, to }: PeriodQuery, signal?: AbortSignal) =>
        http.request('GET', `${ORDERS}/summary`, OrdersSummarySchema, {
          query: { from, to },
          ...withSignal(signal),
        }),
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
      /** Cancels a shipment that was not dispatched yet. */
      cancel: (id: string, signal?: AbortSignal) =>
        http.request('POST', `${SHIPMENTS}/${pathSegment(id)}/cancel`, ShipmentSchema, {
          body: {},
          ...withSignal(signal),
        }),
      /** Counts by status, and deliveries in `[from, to)` with how many were on time. */
      summary: ({ from, to }: PeriodQuery, signal?: AbortSignal) =>
        http.request('GET', `${SHIPMENTS}/summary`, ShipmentsSummarySchema, {
          query: { from, to },
          ...withSignal(signal),
        }),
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
    occurrences: {
      list: (
        { shipmentId, status, type, severity, assignee, limit, offset }: ListOccurrencesParams = {},
        signal?: AbortSignal,
      ) =>
        http.request('GET', OCCURRENCES, ListOccurrencesResponseSchema, {
          query: { shipmentId, status, type, severity, assignee, limit, offset },
          ...withSignal(signal),
        }),
      /** Counts by status and severity. */
      summary: (signal?: AbortSignal) =>
        http.request('GET', `${OCCURRENCES}/summary`, OccurrencesSummarySchema, withSignal(signal)),
      /** With the handling history, oldest first. */
      get: (id: string, signal?: AbortSignal) =>
        http.request(
          'GET',
          `${OCCURRENCES}/${pathSegment(id)}`,
          OccurrenceSchema,
          withSignal(signal),
        ),
      open: (body: OpenOccurrenceRequest, signal?: AbortSignal) =>
        http.request('POST', OCCURRENCES, OccurrenceSchema, { body, ...withSignal(signal) }),
      assign: (id: string, body: AssignOccurrenceRequest, signal?: AbortSignal) =>
        occurrenceStep(id, 'assign', body, signal),
      addNote: (id: string, body: AddOccurrenceNoteRequest, signal?: AbortSignal) =>
        occurrenceStep(id, 'notes', body, signal),
      resolve: (id: string, body: ResolveOccurrenceRequest, signal?: AbortSignal) =>
        occurrenceStep(id, 'resolve', body, signal),
      close: (id: string, body: CloseOccurrenceRequest, signal?: AbortSignal) =>
        occurrenceStep(id, 'close', body, signal),
      reopen: (id: string, body: ReopenOccurrenceRequest, signal?: AbortSignal) =>
        occurrenceStep(id, 'reopen', body, signal),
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
