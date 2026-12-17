import { callerOf } from '../../../shared/http/authentication.js';
import {
  AddOccurrenceNoteRequestSchema,
  ApiErrorResponseSchema,
  AssignOccurrenceRequestSchema,
  CloseOccurrenceRequestSchema,
  ListOccurrencesQuerySchema,
  ListOccurrencesResponseSchema,
  OCCURRENCE_SEVERITIES,
  OCCURRENCE_STATUSES,
  OccurrenceParamsSchema,
  OccurrencesSummarySchema,
  OccurrenceSchema,
  OpenOccurrenceRequestSchema,
  ReopenOccurrenceRequestSchema,
  ResolveOccurrenceRequestSchema,
  type Occurrence as OccurrenceDto,
  type OccurrenceSummary,
} from '@tms/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { OccurrenceUseCases } from '../application/occurrence-use-cases.js';
import type { Occurrence } from '../domain/occurrence.js';

export interface OccurrencesRoutesOptions {
  useCases: OccurrenceUseCases;
}

function toSummary(occurrence: Occurrence): OccurrenceSummary {
  const {
    actions: _actions,
    resolvedAt,
    closedAt,
    createdAt,
    updatedAt,
    ...rest
  } = occurrence.snapshot();
  return {
    ...rest,
    resolvedAt: resolvedAt?.toISOString() ?? null,
    closedAt: closedAt?.toISOString() ?? null,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}

function toDto(occurrence: Occurrence): OccurrenceDto {
  return {
    ...toSummary(occurrence),
    actions: occurrence.snapshot().actions.map((a) => ({
      ...a,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

const errors = {
  400: ApiErrorResponseSchema,
  404: ApiErrorResponseSchema,
  422: ApiErrorResponseSchema,
};

/** Thin HTTP adapter: translate HTTP <-> use cases, no logic of its own. */
export const occurrencesRoutes: FastifyPluginAsyncZod<OccurrencesRoutesOptions> = async (
  app,
  { useCases },
) => {
  app.post(
    '/occurrences',
    {
      schema: {
        tags: ['Occurrences'],
        summary: 'Open an occurrence',
        description:
          'Manual, or from a tracking event (`trackingEventId`, which also identifies the ' +
          'shipment). A shipment has at most one active occurrence per type and cause ' +
          '(`409 OCCURRENCE_ALREADY_OPEN`).',
        body: OpenOccurrenceRequestSchema,
        response: { 201: OccurrenceSchema, ...errors, 409: ApiErrorResponseSchema },
      },
    },
    async (request, reply) =>
      reply.status(201).send(toDto(await useCases.openOccurrence(callerOf(request), request.body))),
  );

  app.get(
    '/occurrences',
    {
      schema: {
        tags: ['Occurrences'],
        summary: 'List occurrences',
        description: 'Newest first. Filter by shipment, status, type, severity and assignee.',
        querystring: ListOccurrencesQuerySchema,
        response: { 200: ListOccurrencesResponseSchema, 400: ApiErrorResponseSchema },
      },
    },
    async (request) => {
      const { limit, offset } = request.query;
      const page = await useCases.listOccurrences(callerOf(request), request.query);
      return { items: page.items.map(toSummary), total: page.total, limit, offset };
    },
  );

  app.get(
    '/occurrences/summary',
    {
      schema: {
        tags: ['Occurrences'],
        summary: 'Count occurrences',
        description: 'Occurrences in each status now, by severity, over all occurrences.',
        response: { 200: OccurrencesSummarySchema },
      },
    },
    async (request) => {
      const counts = await useCases.summarizeOccurrences(callerOf(request));
      const bySeverity = (status: (typeof OCCURRENCE_STATUSES)[number]) =>
        Object.fromEntries(
          OCCURRENCE_SEVERITIES.map((severity) => [severity, counts[status]?.[severity] ?? 0]),
        ) as Record<(typeof OCCURRENCE_SEVERITIES)[number], number>;
      return {
        byStatus: Object.fromEntries(
          OCCURRENCE_STATUSES.map((status) => [status, bySeverity(status)]),
        ) as Record<(typeof OCCURRENCE_STATUSES)[number], ReturnType<typeof bySeverity>>,
      };
    },
  );

  app.get(
    '/occurrences/:id',
    {
      schema: {
        tags: ['Occurrences'],
        summary: 'Get an occurrence with its handling history',
        params: OccurrenceParamsSchema,
        response: {
          200: OccurrenceSchema,
          400: ApiErrorResponseSchema,
          404: ApiErrorResponseSchema,
        },
      },
    },
    async (request) => toDto(await useCases.getOccurrence(callerOf(request), request.params.id)),
  );

  app.post(
    '/occurrences/:id/assign',
    {
      schema: {
        tags: ['Occurrences'],
        summary: 'Assign an owner',
        description: 'Moves an `open` occurrence to `in_progress`; an owner can be replaced.',
        params: OccurrenceParamsSchema,
        body: AssignOccurrenceRequestSchema,
        response: { 200: OccurrenceSchema, ...errors, 409: ApiErrorResponseSchema },
      },
    },
    async (request) =>
      toDto(
        await useCases.assignOccurrence(callerOf(request), {
          id: request.params.id,
          ...request.body,
        }),
      ),
  );

  app.post(
    '/occurrences/:id/notes',
    {
      schema: {
        tags: ['Occurrences'],
        summary: 'Add an investigation note',
        params: OccurrenceParamsSchema,
        body: AddOccurrenceNoteRequestSchema,
        response: { 200: OccurrenceSchema, ...errors, 409: ApiErrorResponseSchema },
      },
    },
    async (request) =>
      toDto(await useCases.addNote(callerOf(request), { id: request.params.id, ...request.body })),
  );

  app.post(
    '/occurrences/:id/resolve',
    {
      schema: {
        tags: ['Occurrences'],
        summary: 'Resolve an occurrence with an outcome',
        params: OccurrenceParamsSchema,
        body: ResolveOccurrenceRequestSchema,
        response: { 200: OccurrenceSchema, ...errors, 409: ApiErrorResponseSchema },
      },
    },
    async (request) =>
      toDto(
        await useCases.resolveOccurrence(callerOf(request), {
          id: request.params.id,
          ...request.body,
        }),
      ),
  );

  app.post(
    '/occurrences/:id/close',
    {
      schema: {
        tags: ['Occurrences'],
        summary: 'Close an occurrence',
        description:
          '`resolved` confirms a resolved occurrence. `false_positive` closes an unresolved one ' +
          'and needs a `note` with the reason.',
        params: OccurrenceParamsSchema,
        body: CloseOccurrenceRequestSchema,
        response: { 200: OccurrenceSchema, ...errors, 409: ApiErrorResponseSchema },
      },
    },
    async (request) =>
      toDto(
        await useCases.closeOccurrence(callerOf(request), {
          id: request.params.id,
          ...request.body,
        }),
      ),
  );

  app.post(
    '/occurrences/:id/reopen',
    {
      schema: {
        tags: ['Occurrences'],
        summary: 'Reopen a closed occurrence',
        description: 'Fails with `409 OCCURRENCE_ALREADY_OPEN` if an active one now exists.',
        params: OccurrenceParamsSchema,
        body: ReopenOccurrenceRequestSchema,
        response: { 200: OccurrenceSchema, ...errors, 409: ApiErrorResponseSchema },
      },
    },
    async (request) =>
      toDto(
        await useCases.reopenOccurrence(callerOf(request), {
          id: request.params.id,
          ...request.body,
        }),
      ),
  );
};
