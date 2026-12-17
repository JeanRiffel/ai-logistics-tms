import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  ActionKind,
  CloseReason,
  OccurrenceSeverity,
  OccurrenceSource,
  OccurrenceStatus,
  OccurrenceType,
  Resolution,
} from '../../domain/occurrence.js';

export const occurrencesSchema = pgSchema('occurrences');

export const occurrences = occurrencesSchema.table(
  'occurrences',
  {
    id: uuid().primaryKey(),
    // References to other modules' data by ID only: no cross-schema foreign keys (ADR-002).
    shipmentId: uuid().notNull(),
    trackingEventId: uuid(),
    type: text().$type<OccurrenceType>().notNull(),
    severity: text().$type<OccurrenceSeverity>().notNull(),
    cause: text().notNull(),
    description: text().notNull(),
    source: text().$type<OccurrenceSource>().notNull(),
    status: text().$type<OccurrenceStatus>().notNull(),
    assignee: text(),
    resolution: jsonb().$type<Resolution>(),
    closeReason: text().$type<CloseReason>(),
    resolvedAt: timestamp({ withTimezone: true }),
    closedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull(),
    version: integer().notNull().default(1),
  },
  (table) => [
    // One active occurrence per shipment, type and cause.
    uniqueIndex('occurrences_one_active_per_cause')
      .on(table.shipmentId, table.type, table.cause)
      .where(sql`${table.status} in ('open', 'in_progress', 'resolved')`),
    index('occurrences_status_created_at_idx').on(table.status, table.createdAt),
    index('occurrences_shipment_idx').on(table.shipmentId),
  ],
);

/** Append-only handling history. */
export const occurrenceActions = occurrencesSchema.table(
  'occurrence_actions',
  {
    id: uuid().primaryKey(),
    occurrenceId: uuid()
      .notNull()
      .references(() => occurrences.id),
    kind: text().$type<ActionKind>().notNull(),
    actor: text().notNull(),
    /** `false` for rows written when the actor was declared by the client; new rows are `true`. */
    verified: boolean().notNull().default(false),
    note: text(),
    fromStatus: text().$type<OccurrenceStatus>(),
    toStatus: text().$type<OccurrenceStatus>().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull(),
  },
  (table) => [index('occurrence_actions_history_idx').on(table.occurrenceId, table.createdAt)],
);
