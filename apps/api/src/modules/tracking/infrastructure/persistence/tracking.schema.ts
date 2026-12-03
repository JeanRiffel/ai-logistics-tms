import { index, pgSchema, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { NormalizedStatus } from '../../domain/carrier-status.js';

export const trackingSchema = pgSchema('tracking');

export const trackingEvents = trackingSchema.table(
  'tracking_events',
  {
    id: uuid().primaryKey(),
    // References to other modules' data by ID only: no cross-schema foreign keys (ADR-002).
    shipmentId: uuid(),
    carrierId: uuid().notNull(),
    trackingCode: text().notNull(),
    carrierStatus: text().notNull(),
    normalizedStatus: text().$type<NormalizedStatus>().notNull(),
    occurredAt: timestamp({ withTimezone: true }).notNull(),
    recordedAt: timestamp({ withTimezone: true }).notNull(),
    location: text(),
    source: text().notNull(),
    rawReference: text(),
  },
  (table) => [
    // The same carrier report is stored once, which makes ingestion idempotent.
    uniqueIndex('tracking_events_carrier_report_unique').on(
      table.carrierId,
      table.trackingCode,
      table.carrierStatus,
      table.occurredAt,
    ),
    index('tracking_events_shipment_timeline_idx').on(
      table.shipmentId,
      table.occurredAt,
      table.recordedAt,
      table.id,
    ),
  ],
);
