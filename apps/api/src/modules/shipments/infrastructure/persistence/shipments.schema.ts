import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { Destination, Parcel, ShipmentStatus } from '../../domain/shipment.js';

export const shipmentsSchema = pgSchema('shipments');

export const shipments = shipmentsSchema.table(
  'shipments',
  {
    id: uuid().primaryKey(),
    // References to other modules' data by ID only: no cross-schema foreign keys (ADR-002).
    orderId: uuid().notNull(),
    quotationId: uuid().notNull(),
    quoteId: uuid().notNull(),
    carrierId: uuid().notNull(),
    carrierName: text().notNull(),
    serviceCode: text().notNull(),
    serviceName: text().notNull(),
    parcel: jsonb().$type<Parcel>().notNull(),
    destination: jsonb().$type<Destination>().notNull(),
    agreedPriceCents: integer().notNull(),
    promisedBy: timestamp({ withTimezone: true }).notNull(),
    trackingCode: text(),
    status: text().$type<ShipmentStatus>().notNull(),
    dispatchedAt: timestamp({ withTimezone: true }),
    deliveredAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull(),
    version: integer().notNull().default(1),
  },
  (table) => [
    // An order has at most one shipment that is not in a final status.
    uniqueIndex('shipments_one_active_per_order')
      .on(table.orderId)
      .where(sql`${table.status} not in ('delivered', 'returned', 'lost', 'cancelled')`),
    // A tracking code is unique per carrier (several nulls are allowed).
    uniqueIndex('shipments_carrier_tracking_code_unique').on(table.carrierId, table.trackingCode),
    index('shipments_status_created_at_idx').on(table.status, table.createdAt),
  ],
);
