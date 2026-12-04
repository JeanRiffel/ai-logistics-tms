import {
  ApiErrorResponseSchema,
  IngestTrackingEventRequestSchema,
  IngestTrackingEventResponseSchema,
  TrackingTimelineParamsSchema,
  TrackingTimelineSchema,
  type TrackingEvent as TrackingEventDto,
} from '@tms/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { TrackingUseCases } from '../application/tracking-use-cases.js';
import type { TrackingEvent } from '../domain/tracking-event.js';

export interface TrackingRoutesOptions {
  useCases: TrackingUseCases;
}

function toDto(event: TrackingEvent): TrackingEventDto {
  const { occurredAt, recordedAt, ...rest } = event.snapshot();
  return { ...rest, occurredAt: occurredAt.toISOString(), recordedAt: recordedAt.toISOString() };
}

/** Thin HTTP adapter: translate HTTP <-> use cases, no logic of its own. */
export const trackingRoutes: FastifyPluginAsyncZod<TrackingRoutesOptions> = async (
  app,
  { useCases },
) => {
  app.post(
    '/tracking/events',
    {
      schema: {
        tags: ['Tracking'],
        summary: 'Ingest a carrier tracking event',
        description:
          'Provider-neutral ingestion. Idempotent: the same carrier, tracking code, status and ' +
          'time is recorded once (`200` with `duplicate: true` afterwards). An unknown tracking ' +
          'code is kept as an unmatched event. The shipment follows the event only when it is the ' +
          'latest progress report of the timeline (informational events do not count) and the ' +
          'transition is valid; otherwise it is just recorded. An event dated before the dispatch, ' +
          'or more than 5 minutes after its arrival, is recorded but never applied.',
        body: IngestTrackingEventRequestSchema,
        response: {
          200: IngestTrackingEventResponseSchema,
          201: IngestTrackingEventResponseSchema,
          400: ApiErrorResponseSchema,
          404: ApiErrorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await useCases.ingestTrackingEvent({
        ...request.body,
        occurredAt: new Date(request.body.occurredAt),
      });
      return reply.status(result.duplicate ? 200 : 201).send({
        event: toDto(result.event),
        duplicate: result.duplicate,
        statusApplied: result.statusApplied,
      });
    },
  );

  app.get(
    '/shipments/:shipmentId/tracking',
    {
      schema: {
        tags: ['Tracking'],
        summary: 'Get the tracking timeline of a shipment',
        description: 'Events oldest first by the carrier’s time, then arrival time, then id.',
        params: TrackingTimelineParamsSchema,
        response: {
          200: TrackingTimelineSchema,
          400: ApiErrorResponseSchema,
          404: ApiErrorResponseSchema,
        },
      },
    },
    async (request) => {
      const { shipment, events } = await useCases.getShipmentTimeline(request.params.shipmentId);
      return {
        shipmentId: shipment.id,
        shipmentStatus: shipment.status,
        trackingCode: shipment.trackingCode,
        events: events.map(toDto),
      };
    },
  );
};
