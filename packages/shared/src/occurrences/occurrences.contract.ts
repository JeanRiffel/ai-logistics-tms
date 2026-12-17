import { z } from 'zod';
import { countsOf } from '../http/period.contract.js';
import { UuidSchema } from '../http/uuid.contract.js';

export const OCCURRENCE_TYPES = [
  'delay',
  'failed_delivery_attempt',
  'damage',
  'loss',
  'return',
  'address_problem',
  'other',
] as const;
export const OCCURRENCE_SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
export const OCCURRENCE_STATUSES = ['open', 'in_progress', 'resolved', 'closed'] as const;
export const RESOLUTION_OUTCOMES = ['delivered', 'returned', 'compensated', 'other'] as const;
export const OCCURRENCE_ACTION_KINDS = [
  'opened',
  'assigned',
  'note',
  'resolved',
  'closed',
  'reopened',
] as const;

const AssigneeSchema = z.string().trim().min(1).max(100);
const NoteSchema = z.string().trim().min(1).max(2000);

export const OccurrenceActionSchema = z.object({
  id: UuidSchema,
  kind: z.enum(OCCURRENCE_ACTION_KINDS),
  /** Who did it: the signed-in user's name, taken from the session, never from the request. */
  actor: z.string(),
  /** `false` for history recorded before sign-in existed, when the actor was declared by the client. */
  verified: z.boolean(),
  note: z.string().nullable(),
  fromStatus: z.enum(OCCURRENCE_STATUSES).nullable(),
  toStatus: z.enum(OCCURRENCE_STATUSES),
  createdAt: z.iso.datetime(),
});

const occurrenceFields = {
  id: UuidSchema,
  shipmentId: UuidSchema,
  /** Tracking evidence, when the occurrence was raised from an event. */
  trackingEventId: UuidSchema.nullable(),
  type: z.enum(OCCURRENCE_TYPES),
  severity: z.enum(OCCURRENCE_SEVERITIES),
  cause: z.string(),
  description: z.string(),
  source: z.enum(['manual', 'tracking_event']),
  status: z.enum(OCCURRENCE_STATUSES),
  assignee: z.string().nullable(),
  resolution: z.object({ outcome: z.enum(RESOLUTION_OUTCOMES), summary: z.string() }).nullable(),
  closeReason: z.enum(['resolved', 'false_positive']).nullable(),
  resolvedAt: z.iso.datetime().nullable(),
  closedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
};

/** Listing shape: no history. */
export const OccurrenceSummarySchema = z.object(occurrenceFields);

/** Full shape: the append-only handling history, oldest first. */
export const OccurrenceSchema = z.object({
  ...occurrenceFields,
  actions: z.array(OccurrenceActionSchema),
});

export const OccurrenceParamsSchema = z.object({ id: UuidSchema });

/**
 * Request bodies are strict: the actor of a step is the signed-in caller, so a body that sets
 * `actor` is rejected as an unknown field.
 */
export const OpenOccurrenceRequestSchema = z.strictObject({
  /** Required unless `trackingEventId` identifies the shipment. */
  shipmentId: UuidSchema.optional(),
  trackingEventId: UuidSchema.optional(),
  type: z.enum(OCCURRENCE_TYPES),
  severity: z.enum(OCCURRENCE_SEVERITIES),
  /** Short reason; with shipment and type it identifies "the same problem". */
  cause: z.string().trim().min(1).max(100),
  description: z.string().trim().min(1).max(2000),
});

export const AssignOccurrenceRequestSchema = z.strictObject({
  assignee: AssigneeSchema,
  note: NoteSchema.optional(),
});

export const AddOccurrenceNoteRequestSchema = z.strictObject({ note: NoteSchema });

export const ResolveOccurrenceRequestSchema = z.strictObject({
  outcome: z.enum(RESOLUTION_OUTCOMES),
  summary: NoteSchema,
});

export const CloseOccurrenceRequestSchema = z.strictObject({
  /** `resolved` confirms a resolved occurrence; `false_positive` needs a `note` with the reason. */
  reason: z.enum(['resolved', 'false_positive']),
  note: NoteSchema.optional(),
});

export const ReopenOccurrenceRequestSchema = z.strictObject({
  note: NoteSchema.optional(),
});

export const ListOccurrencesQuerySchema = z.object({
  shipmentId: UuidSchema.optional(),
  status: z.enum(OCCURRENCE_STATUSES).optional(),
  type: z.enum(OCCURRENCE_TYPES).optional(),
  severity: z.enum(OCCURRENCE_SEVERITIES).optional(),
  assignee: z.string().trim().min(1).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const ListOccurrencesResponseSchema = z.object({
  items: z.array(OccurrenceSummarySchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int(),
  offset: z.number().int(),
});

export type Occurrence = z.infer<typeof OccurrenceSchema>;
export type OccurrenceSummary = z.infer<typeof OccurrenceSummarySchema>;
export const OccurrencesSummarySchema = z.object({
  /** Occurrences currently in each status, by severity, over all occurrences. */
  byStatus: z.record(z.enum(OCCURRENCE_STATUSES), countsOf(OCCURRENCE_SEVERITIES)),
});

export type ListOccurrencesResponse = z.infer<typeof ListOccurrencesResponseSchema>;
export type OccurrencesSummary = z.infer<typeof OccurrencesSummarySchema>;
export type OccurrenceAction = z.infer<typeof OccurrenceActionSchema>;
export type OpenOccurrenceRequest = z.infer<typeof OpenOccurrenceRequestSchema>;
export type AssignOccurrenceRequest = z.infer<typeof AssignOccurrenceRequestSchema>;
export type AddOccurrenceNoteRequest = z.infer<typeof AddOccurrenceNoteRequestSchema>;
export type ResolveOccurrenceRequest = z.infer<typeof ResolveOccurrenceRequestSchema>;
export type CloseOccurrenceRequest = z.infer<typeof CloseOccurrenceRequestSchema>;
export type ReopenOccurrenceRequest = z.infer<typeof ReopenOccurrenceRequestSchema>;
