import { callerOf } from '../../../shared/http/authentication.js';
import {
  ApiErrorResponseSchema,
  CreateShipmentRequestSchema,
  DispatchShipmentRequestSchema,
  EmptyRequestBodySchema,
  ListShipmentsQuerySchema,
  ListShipmentsResponseSchema,
  SHIPMENT_STATUSES,
  ShipmentParamsSchema,
  ShipmentSchema,
  ShipmentsSummaryQuerySchema,
  ShipmentsSummarySchema,
  type Shipment as ShipmentDto,
} from '@tms/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { ShipmentUseCases } from '../application/shipment-use-cases.js';
import type { Shipment } from '../domain/shipment.js';

export interface ShipmentsRoutesOptions {
  useCases: ShipmentUseCases;
}

function toDto(shipment: Shipment): ShipmentDto {
  const {
    carrierId,
    carrierName,
    serviceCode,
    serviceName,
    promisedBy,
    dispatchedAt,
    deliveredAt,
    createdAt,
    updatedAt,
    ...rest
  } = shipment.snapshot();
  return {
    ...rest,
    carrier: { id: carrierId, name: carrierName, serviceCode, serviceName },
    promisedBy: promisedBy.toISOString(),
    dispatchedAt: dispatchedAt?.toISOString() ?? null,
    deliveredAt: deliveredAt?.toISOString() ?? null,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}

/** Thin HTTP adapter: translate HTTP <-> use cases, no logic of its own. */
export const shipmentsRoutes: FastifyPluginAsyncZod<ShipmentsRoutesOptions> = async (
  app,
  { useCases },
) => {
  app.post(
    '/shipments',
    {
      schema: {
        tags: ['Shipments'],
        summary: 'Create a shipment from a selected quote',
        description:
          'The quotation must have a selected, still valid quote and its order must be ' +
          '`ready_to_ship`. An order has at most one active shipment. Carrier, service, price and ' +
          'promised date are copied from the quote.',
        body: CreateShipmentRequestSchema,
        response: {
          201: ShipmentSchema,
          400: ApiErrorResponseSchema,
          404: ApiErrorResponseSchema,
          409: ApiErrorResponseSchema,
          422: ApiErrorResponseSchema,
        },
      },
    },
    async (request, reply) =>
      reply.status(201).send(toDto(await useCases.createShipment(callerOf(request), request.body))),
  );

  app.get(
    '/shipments',
    {
      schema: {
        tags: ['Shipments'],
        summary: 'List shipments',
        description: 'Newest first. Filter with `orderId` and `status`.',
        querystring: ListShipmentsQuerySchema,
        response: { 200: ListShipmentsResponseSchema, 400: ApiErrorResponseSchema },
      },
    },
    async (request) => {
      const { orderId, status, limit, offset } = request.query;
      const page = await useCases.listShipments(callerOf(request), {
        orderId,
        status,
        limit,
        offset,
      });
      return { items: page.items.map(toDto), total: page.total, limit, offset };
    },
  );

  app.get(
    '/shipments/summary',
    {
      schema: {
        tags: ['Shipments'],
        summary: 'Count shipments',
        description:
          'Shipments in each status now, over all shipments, and shipments delivered in the ' +
          'period `[from, to)`, with how many of them arrived at or before `promisedBy`. Send ' +
          '`from` and `to` as instants with an offset; the API applies no time zone.',
        querystring: ShipmentsSummaryQuerySchema,
        response: { 200: ShipmentsSummarySchema, 400: ApiErrorResponseSchema },
      },
    },
    async (request) => {
      const from = new Date(request.query.from);
      const to = new Date(request.query.to);
      const counts = await useCases.summarizeShipments(callerOf(request), { from, to });
      return {
        byStatus: Object.fromEntries(
          SHIPMENT_STATUSES.map((status) => [status, counts.byStatus[status] ?? 0]),
        ) as Record<(typeof SHIPMENT_STATUSES)[number], number>,
        delivered: {
          period: { from: from.toISOString(), to: to.toISOString() },
          ...counts.delivered,
        },
      };
    },
  );

  app.get(
    '/shipments/:id',
    {
      schema: {
        tags: ['Shipments'],
        summary: 'Get a shipment',
        params: ShipmentParamsSchema,
        response: { 200: ShipmentSchema, 400: ApiErrorResponseSchema, 404: ApiErrorResponseSchema },
      },
    },
    async (request) => toDto(await useCases.getShipment(callerOf(request), request.params.id)),
  );

  app.post(
    '/shipments/:id/dispatch',
    {
      schema: {
        tags: ['Shipments'],
        summary: 'Record the dispatch of a shipment',
        description:
          'Moves a `created` shipment to `dispatched` with the carrier-issued tracking code ' +
          '(unique per carrier) and tells Orders the order shipped. It does not contact the carrier. ' +
          'The order must still be `ready_to_ship` (`422 ORDER_NOT_SHIPPABLE`).',
        params: ShipmentParamsSchema,
        body: DispatchShipmentRequestSchema,
        response: {
          200: ShipmentSchema,
          400: ApiErrorResponseSchema,
          404: ApiErrorResponseSchema,
          409: ApiErrorResponseSchema,
          422: ApiErrorResponseSchema,
        },
      },
    },
    async (request) =>
      toDto(
        await useCases.dispatchShipment(callerOf(request), {
          id: request.params.id,
          ...request.body,
        }),
      ),
  );

  app.post(
    '/shipments/:id/cancel',
    {
      schema: {
        tags: ['Shipments'],
        summary: 'Cancel a shipment that was not dispatched',
        description:
          'Cancelling after dispatch needs a carrier request and an approval, which is not ' +
          'supported yet (`422 SHIPMENT_INVALID_TRANSITION`). The order stays `ready_to_ship`. ' +
          'Send `{}` as the body.',
        params: ShipmentParamsSchema,
        body: EmptyRequestBodySchema,
        response: {
          200: ShipmentSchema,
          400: ApiErrorResponseSchema,
          404: ApiErrorResponseSchema,
          409: ApiErrorResponseSchema,
          422: ApiErrorResponseSchema,
        },
      },
    },
    async (request) => toDto(await useCases.cancelShipment(callerOf(request), request.params.id)),
  );
};
