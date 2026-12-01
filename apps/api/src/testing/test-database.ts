import { describe } from 'vitest';

/**
 * Persistence tests need a real PostgreSQL (`TEST_DATABASE_URL`, an empty throwaway database).
 * Without it they are skipped locally, but never in CI, where a missing database must fail loudly.
 */
export const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl && process.env.CI) {
  throw new Error('TEST_DATABASE_URL must be set in CI so persistence tests actually run');
}

export const describeWithDatabase = describe.skipIf(!testDatabaseUrl);
