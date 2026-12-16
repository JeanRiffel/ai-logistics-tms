import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const carriersSchema = pgSchema('carriers');

export const carriers = carriersSchema.table('carriers', {
  id: uuid().primaryKey(),
  legalName: text().notNull(),
  tradeName: text(),
  cnpj: text().notNull().unique('carriers_cnpj_unique'),
  active: boolean().notNull().default(true),
  createdAt: timestamp({ withTimezone: true }).notNull(),
  updatedAt: timestamp({ withTimezone: true }).notNull(),
  version: integer().notNull().default(1),
});

/** Tracking signing secrets (ADR-008), encrypted. Current has no `expiresAt`. */
export const trackingSecrets = carriersSchema.table(
  'tracking_secrets',
  {
    id: uuid().primaryKey(),
    carrierId: uuid()
      .notNull()
      .references(() => carriers.id, { onDelete: 'cascade' }),
    sealed: text().notNull(),
    keyVersion: integer().notNull().default(1),
    createdAt: timestamp({ withTimezone: true }).notNull(),
    expiresAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    index('tracking_secrets_carrier_idx').on(table.carrierId),
    uniqueIndex('tracking_secrets_one_current')
      .on(table.carrierId)
      .where(sql`${table.expiresAt} is null`),
  ],
);
