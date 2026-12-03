import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDatabaseConnection } from '../shared/database/database.js';

/**
 * Applies the committed migrations once, before any test file starts. Integration test files run
 * in parallel against the same database, and migrating from each of them concurrently races on
 * creating the schemas. Each file still calls `migrate` itself, which is then a no-op.
 */
export default async function setup(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return;

  const connection = createDatabaseConnection({ url, poolMax: 1 });
  try {
    await migrate(connection.db, {
      migrationsFolder: './drizzle',
      migrationsSchema: 'drizzle',
      migrationsTable: '__drizzle_migrations',
    });
  } finally {
    await connection.close();
  }
}
