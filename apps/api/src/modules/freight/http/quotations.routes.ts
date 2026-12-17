import { callerOf } from '../../../shared/http/authentication.js';
import {
  ApiErrorResponseSchema,
  CreateQuotationRequestSchema,
  GetQuotationQuerySchema,
  ListQuotationsQuerySchema,
  ListQuotationsResponseSchema,
  QuotationParamsSchema,
  QuotationSchema,
  SelectQuoteRequestSchema,
  type Quotation as QuotationDto,
  type QuoteRanking,
} from '@tms/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { QuotationUseCases } from '../application/quotation-use-cases.js';
import type { Quotation } from '../domain/quotation.js';

export interface QuotationsRoutesOptions {
  useCases: QuotationUseCases;
}

function toDto(quotation: Quotation, ranking: QuoteRanking = 'cheapest'): QuotationDto {
  const { createdAt, updatedAt, quotes: _quotes, ...rest } = quotation.snapshot();
  return {
    ...rest,
    quotes: quotation.ranked(ranking).map(({ quote, rank }) => ({
      ...quote,
      validUntil: quote.validUntil?.toISOString() ?? null,
      rank,
    })),
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}

/** Thin HTTP adapter: translate HTTP <-> use cases, no logic of its own. */
export const quotationsRoutes: FastifyPluginAsyncZod<QuotationsRoutesOptions> = async (
  app,
  { useCases },
) => {
  app.post(
    '/quotations',
    {
      schema: {
        tags: ['Freight'],
        summary: 'Request a freight quotation for an order',
        description:
          'Asks every active carrier for a price and lead time per service. Carriers that fail ' +
          'are recorded as failed quotes; the quotation is `no_quote` when no quote is valid. ' +
          'The order must be `ready_to_ship`. Request again to requote.',
        body: CreateQuotationRequestSchema,
        response: {
          201: QuotationSchema,
          400: ApiErrorResponseSchema,
          404: ApiErrorResponseSchema,
          422: ApiErrorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const quotation = await useCases.requestQuotation(callerOf(request), request.body);
      return reply.status(201).send(toDto(quotation));
    },
  );

  app.get(
    '/quotations',
    {
      schema: {
        tags: ['Freight'],
        summary: 'List quotations',
        description: 'Newest first. Filter with `orderId` and `status`.',
        querystring: ListQuotationsQuerySchema,
        response: { 200: ListQuotationsResponseSchema, 400: ApiErrorResponseSchema },
      },
    },
    async (request) => {
      const { orderId, status, limit, offset } = request.query;
      const page = await useCases.listQuotations(callerOf(request), {
        orderId,
        status,
        limit,
        offset,
      });
      return { items: page.items.map((q) => toDto(q)), total: page.total, limit, offset };
    },
  );

  app.get(
    '/quotations/:id',
    {
      schema: {
        tags: ['Freight'],
        summary: 'Get a quotation and compare its quotes',
        description:
          'Quotes come ranked by `rankBy`: `cheapest` (default), `fastest` or `balanced` ' +
          '(price and lead time weighted equally). Failed quotes follow, unranked.',
        params: QuotationParamsSchema,
        querystring: GetQuotationQuerySchema,
        response: {
          200: QuotationSchema,
          400: ApiErrorResponseSchema,
          404: ApiErrorResponseSchema,
        },
      },
    },
    async (request) =>
      toDto(
        await useCases.getQuotation(callerOf(request), request.params.id),
        request.query.rankBy,
      ),
  );

  app.post(
    '/quotations/:id/select',
    {
      schema: {
        tags: ['Freight'],
        summary: 'Select a quote',
        description:
          'Freezes the chosen quote. A quote can be selected once per quotation, only while it is ' +
          'valid and the order is `ready_to_ship`.',
        params: QuotationParamsSchema,
        body: SelectQuoteRequestSchema,
        response: {
          200: QuotationSchema,
          400: ApiErrorResponseSchema,
          404: ApiErrorResponseSchema,
          409: ApiErrorResponseSchema,
          422: ApiErrorResponseSchema,
        },
      },
    },
    async (request) =>
      toDto(
        await useCases.selectQuote(callerOf(request), {
          quotationId: request.params.id,
          quoteId: request.body.quoteId,
        }),
      ),
  );
};
