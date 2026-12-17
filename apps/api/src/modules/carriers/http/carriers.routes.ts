import { callerOf } from '../../../shared/http/authentication.js';
import {
  ApiErrorResponseSchema,
  CarrierParamsSchema,
  CarrierSchema,
  CreateCarrierRequestSchema,
  ListCarriersQuerySchema,
  ListCarriersResponseSchema,
  UpdateCarrierRequestSchema,
  type Carrier as CarrierDto,
} from '@tms/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { CarrierUseCases } from '../application/carrier-use-cases.js';
import type { Carrier } from '../domain/carrier.js';

export interface CarriersRoutesOptions {
  useCases: CarrierUseCases;
}

function toDto(carrier: Carrier): CarrierDto {
  return {
    id: carrier.id,
    legalName: carrier.legalName,
    tradeName: carrier.tradeName,
    cnpj: carrier.cnpj,
    active: carrier.active,
    createdAt: carrier.createdAt.toISOString(),
    updatedAt: carrier.updatedAt.toISOString(),
  };
}

/** Thin HTTP adapter: translate HTTP <-> use cases, no logic of its own. */
export const carriersRoutes: FastifyPluginAsyncZod<CarriersRoutesOptions> = async (
  app,
  { useCases },
) => {
  app.post(
    '/carriers',
    {
      schema: {
        tags: ['Carriers'],
        summary: 'Register a carrier',
        body: CreateCarrierRequestSchema,
        response: { 201: CarrierSchema, 400: ApiErrorResponseSchema, 409: ApiErrorResponseSchema },
      },
    },
    async (request, reply) => {
      const carrier = await useCases.registerCarrier(callerOf(request), request.body);
      return reply.status(201).send(toDto(carrier));
    },
  );

  app.get(
    '/carriers',
    {
      schema: {
        tags: ['Carriers'],
        summary: 'List carriers',
        description: 'Ordered by legal name. Filter with `active=true|false`.',
        querystring: ListCarriersQuerySchema,
        response: { 200: ListCarriersResponseSchema, 400: ApiErrorResponseSchema },
      },
    },
    async (request) => {
      const { active, limit, offset } = request.query;
      const page = await useCases.listCarriers(callerOf(request), { active, limit, offset });
      return { items: page.items.map(toDto), total: page.total, limit, offset };
    },
  );

  app.get(
    '/carriers/:id',
    {
      schema: {
        tags: ['Carriers'],
        summary: 'Get a carrier',
        params: CarrierParamsSchema,
        response: { 200: CarrierSchema, 400: ApiErrorResponseSchema, 404: ApiErrorResponseSchema },
      },
    },
    async (request) => toDto(await useCases.getCarrier(callerOf(request), request.params.id)),
  );

  app.patch(
    '/carriers/:id',
    {
      schema: {
        tags: ['Carriers'],
        summary: 'Update a carrier',
        description:
          'Partial update of legal name, trade name (`null` clears it) and `active`. ' +
          'The CNPJ cannot change. Carriers are deactivated, never deleted.',
        params: CarrierParamsSchema,
        body: UpdateCarrierRequestSchema,
        response: {
          200: CarrierSchema,
          400: ApiErrorResponseSchema,
          404: ApiErrorResponseSchema,
          409: ApiErrorResponseSchema,
        },
      },
    },
    async (request) =>
      toDto(
        await useCases.updateCarrier(callerOf(request), { id: request.params.id, ...request.body }),
      ),
  );
};
