import { index, integer, jsonb, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { QuotationRequest, QuotationStatus } from '../../domain/quotation.js';

export const freightSchema = pgSchema('freight');

/** A quote as stored: `validUntil` is an ISO string because it lives inside a jsonb document. */
export interface StoredQuote {
  id: string;
  carrierId: string;
  serviceCode: string;
  serviceName: string;
  priceCents: number | null;
  leadTimeBusinessDays: number | null;
  validUntil: string | null;
  failure: { code: string; message: string } | null;
}

export const quotations = freightSchema.table(
  'quotations',
  {
    id: uuid().primaryKey(),
    // Reference to an order by ID only: no cross-schema foreign key (ADR-002).
    orderId: uuid().notNull(),
    status: text().$type<QuotationStatus>().notNull(),
    request: jsonb().$type<QuotationRequest>().notNull(),
    quotes: jsonb().$type<StoredQuote[]>().notNull(),
    selectedQuoteId: uuid(),
    createdAt: timestamp({ withTimezone: true }).notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull(),
    version: integer().notNull().default(1),
  },
  (table) => [index('quotations_order_id_idx').on(table.orderId, table.createdAt)],
);
