import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

/**
 * Schema-agnostic Drizzle client. It deliberately knows no tables: each module imports its own
 * table definitions and queries them with the query builder (`db.select().from(table)`).
 * See ADR-002.
 */
export type Database = PostgresJsDatabase;

/** Owns the connection pool. Created once by the composition root (`main.ts`). */
export interface DatabaseConnection {
  readonly db: Database;
  /** Round-trips a trivial query; rejects when the database is unreachable. */
  ping(): Promise<void>;
  close(): Promise<void>;
}

export interface DatabaseOptions {
  url: string;
  poolMax: number;
  /** Overrides the URL's `sslmode`. `require` encrypts without verifying the server certificate. */
  ssl?: 'disable' | 'require' | 'verify-full';
}

export function createDatabaseConnection(options: DatabaseOptions): DatabaseConnection {
  // postgres.js connects lazily, so creating the pool never blocks startup.
  const client = postgres(options.url, {
    max: options.poolMax,
    connect_timeout: 5,
    onnotice: () => {},
    // Only when set: an `ssl` key, even `undefined`, would hide the URL's `sslmode`.
    ...(options.ssl && { ssl: options.ssl === 'disable' ? false : options.ssl }),
  });

  const db = drizzle(client, { casing: 'snake_case' });

  return {
    db,
    async ping() {
      await client`select 1`;
    },
    async close() {
      await client.end({ timeout: 5 });
    },
  };
}
