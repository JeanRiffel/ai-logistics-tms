import { boolean, integer, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';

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
