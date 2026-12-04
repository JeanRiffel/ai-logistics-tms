import { z } from 'zod';
import { UuidSchema } from '../http/uuid.contract.js';
import { SHIPMENT_STATUSES } from '../shipments/shipments.contract.js';

export const NORMALIZED_TRACKING_STATUSES = [
  'dispatched',
  'in_transit',
  'out_for_delivery',
  'delivery_attempt_failed',
  'delivered',
  'returning',
  'returned',
  'lost',
  'unknown',
] as const;

/** Provider-neutral event: any carrier adapter translates its payload into this. */
export const IngestTrackingEventRequestSchema = z.object({
  carrierId: UuidSchema,
  /** The carrier-issued code of the shipment the event is about. */
  trackingCode: z.string().trim().min(1).max(100),
  /** The carrier's own wording, stored as reported. */
  carrierStatus: z.string().trim().min(1).max(100),
  /** When the carrier says it happened, from 2000 to 2099. */
  occurredAt: z.iso
    .datetime()
    .refine(
      (value) => value >= '2000' && value < '2100',
      'Must be between the years 2000 and 2099',
    ),
  location: z.string().trim().max(200).nullish(),
  /** Channel that delivered the event, for example `mock`, `webhook` or `manual`. */
  source: z.string().trim().min(1).max(50),
  /** Opaque pointer to the original provider payload. */
  rawReference: z.string().trim().max(500).nullish(),
});

export const TrackingEventSchema = z.object({
  id: UuidSchema,
  /** `null` for an unmatched event (no shipment has that tracking code). */
  shipmentId: UuidSchema.nullable(),
  carrierId: UuidSchema,
  trackingCode: z.string(),
  carrierStatus: z.string(),
  normalizedStatus: z.enum(NORMALIZED_TRACKING_STATUSES),
  occurredAt: z.iso.datetime(),
  recordedAt: z.iso.datetime(),
  location: z.string().nullable(),
  source: z.string(),
  rawReference: z.string().nullable(),
});

export const IngestTrackingEventResponseSchema = z.object({
  event: TrackingEventSchema,
  /** True when the same event had been recorded before; nothing new was stored. */
  duplicate: z.boolean(),
  /** True when this event moved the shipment to a new status. */
  statusApplied: z.boolean(),
});

export const TrackingTimelineParamsSchema = z.object({ shipmentId: UuidSchema });

export const TrackingTimelineSchema = z.object({
  shipmentId: UuidSchema,
  shipmentStatus: z.enum(SHIPMENT_STATUSES),
  trackingCode: z.string().nullable(),
  /** Oldest first, by the carrier's time. */
  events: z.array(TrackingEventSchema),
});

export type IngestTrackingEventRequest = z.infer<typeof IngestTrackingEventRequestSchema>;
export type IngestTrackingEventResponse = z.infer<typeof IngestTrackingEventResponseSchema>;
export type TrackingEvent = z.infer<typeof TrackingEventSchema>;
export type TrackingTimeline = z.infer<typeof TrackingTimelineSchema>;
