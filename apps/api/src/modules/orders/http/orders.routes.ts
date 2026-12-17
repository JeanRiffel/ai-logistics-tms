import { callerOf } from '../../../shared/http/authentication.js';
import {
  ApiErrorResponseSchema,
  CreateOrderRequestSchema,
  EmptyRequestBodySchema,
  ListOrdersQuerySchema,
  ListOrdersResponseSchema,
  OrderParamsSchema,
  ORDER_STATUSES,
  OrderSchema,
  OrdersSummaryQuerySchema,
  OrdersSummarySchema,
  type Order as OrderDto,
} from '@tms/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { OrderUseCases } from '../application/order-use-cases.js';
import type { Order } from '../domain/order.js';

export interface OrdersRoutesOptions {
  useCases: OrderUseCases;
}

function toDto(order: Order): OrderDto {
  const { receivedAt, updatedAt, ...rest } = order.snapshot();
  return { ...rest, receivedAt: receivedAt.toISOString(), updatedAt: updatedAt.toISOString() };
}

/** Thin HTTP adapter: translate HTTP <-> use cases, no logic of its own. */
export const ordersRoutes: FastifyPluginAsyncZod<OrdersRoutesOptions> = async (
  app,
  { useCases },
) => {
  app.post(
    '/orders',
    {
      schema: {
        tags: ['Orders'],
        summary: 'Create an order',
        description:
          'Items without measures leave the order `pending_data`; when every item has weight and ' +
          'dimensions the order is `ready_to_ship`. `source` + `externalReference` is unique.',
        body: CreateOrderRequestSchema,
        response: { 201: OrderSchema, 400: ApiErrorResponseSchema, 409: ApiErrorResponseSchema },
      },
    },
    async (request, reply) => {
      const { recipient, deliveryAddress, items, ...body } = request.body;
      const order = await useCases.createOrder(callerOf(request), {
        ...body,
        recipient: { ...recipient, email: recipient.email ?? null, phone: recipient.phone ?? null },
        deliveryAddress: { ...deliveryAddress, complement: deliveryAddress.complement ?? null },
        items: items.map((item) => ({
          ...item,
          weightGrams: item.weightGrams ?? null,
          lengthMm: item.lengthMm ?? null,
          widthMm: item.widthMm ?? null,
          heightMm: item.heightMm ?? null,
        })),
      });
      return reply.status(201).send(toDto(order));
    },
  );

  app.get(
    '/orders',
    {
      schema: {
        tags: ['Orders'],
        summary: 'List orders',
        description: 'Newest first. Filter with `status`.',
        querystring: ListOrdersQuerySchema,
        response: { 200: ListOrdersResponseSchema, 400: ApiErrorResponseSchema },
      },
    },
    async (request) => {
      const { status, limit, offset } = request.query;
      const page = await useCases.listOrders(callerOf(request), { status, limit, offset });
      return { items: page.items.map(toDto), total: page.total, limit, offset };
    },
  );

  app.get(
    '/orders/summary',
    {
      schema: {
        tags: ['Orders'],
        summary: 'Count orders',
        description:
          'Orders in each status now, over all orders, and orders received in the period ' +
          '`[from, to)`. Send `from` and `to` as instants with an offset; the API applies no time ' +
          'zone, so the caller decides where its day starts.',
        querystring: OrdersSummaryQuerySchema,
        response: { 200: OrdersSummarySchema, 400: ApiErrorResponseSchema },
      },
    },
    async (request) => {
      const from = new Date(request.query.from);
      const to = new Date(request.query.to);
      const counts = await useCases.summarizeOrders(callerOf(request), { from, to });
      return {
        byStatus: Object.fromEntries(
          ORDER_STATUSES.map((status) => [status, counts.byStatus[status] ?? 0]),
        ) as Record<(typeof ORDER_STATUSES)[number], number>,
        received: {
          period: { from: from.toISOString(), to: to.toISOString() },
          count: counts.received,
        },
      };
    },
  );

  app.get(
    '/orders/:id',
    {
      schema: {
        tags: ['Orders'],
        summary: 'Get an order',
        params: OrderParamsSchema,
        response: { 200: OrderSchema, 400: ApiErrorResponseSchema, 404: ApiErrorResponseSchema },
      },
    },
    async (request) => toDto(await useCases.getOrder(callerOf(request), request.params.id)),
  );

  app.post(
    '/orders/:id/cancel',
    {
      schema: {
        tags: ['Orders'],
        summary: 'Cancel an order',
        description:
          'Allowed until the order ships. A shipped or cancelled order cannot be cancelled. ' +
          'Its open shipment, if any, is cancelled with it. Send `{}` as the body.',
        params: OrderParamsSchema,
        body: EmptyRequestBodySchema,
        response: {
          200: OrderSchema,
          400: ApiErrorResponseSchema,
          404: ApiErrorResponseSchema,
          409: ApiErrorResponseSchema,
          422: ApiErrorResponseSchema,
        },
      },
    },
    async (request) => toDto(await useCases.cancelOrder(callerOf(request), request.params.id)),
  );
};
