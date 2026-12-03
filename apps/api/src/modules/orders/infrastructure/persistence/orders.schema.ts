import {
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import type { DeliveryAddress, OrderItem, OrderStatus, Recipient } from '../../domain/order.js';

export const ordersSchema = pgSchema('orders');

export const orders = ordersSchema.table(
  'orders',
  {
    id: uuid().primaryKey(),
    source: text().notNull(),
    externalReference: text().notNull(),
    status: text().$type<OrderStatus>().notNull(),
    // Owned by the order and always loaded with it, so they are stored as documents.
    recipient: jsonb().$type<Recipient>().notNull(),
    deliveryAddress: jsonb().$type<DeliveryAddress>().notNull(),
    items: jsonb().$type<OrderItem[]>().notNull(),
    declaredValueCents: integer().notNull(),
    receivedAt: timestamp({ withTimezone: true }).notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull(),
    version: integer().notNull().default(1),
  },
  (table) => [
    unique('orders_source_external_reference_unique').on(table.source, table.externalReference),
    index('orders_status_received_at_idx').on(table.status, table.receivedAt),
  ],
);
