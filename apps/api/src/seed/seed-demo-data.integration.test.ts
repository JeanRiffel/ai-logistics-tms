import { randomUUID } from 'node:crypto';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { AppInstance } from '../shared/http/types.js';
import { createDatabaseConnection, type DatabaseConnection } from '../shared/database/database.js';
import { buildTestApp } from '../testing/build-test-app.js';
import { describeWithDatabase, testDatabaseUrl } from '../testing/test-database.js';
import { seedDemoData } from './seed-demo-data.js';

// The seed needs an empty database while other integration tests share the test one, so it gets
// its own throwaway database on the same server.
describeWithDatabase('demo data seed', () => {
  const name = `seed_test_${randomUUID().replaceAll('-', '')}`;
  let database: DatabaseConnection;
  let app: AppInstance;

  async function onServer(statement: string) {
    const client = postgres(testDatabaseUrl!, { max: 1, onnotice: () => {} });
    await client.unsafe(statement);
    await client.end();
  }

  beforeAll(async () => {
    await onServer(`create database ${name}`);
    const url = new URL(testDatabaseUrl!);
    url.pathname = `/${name}`;
    database = createDatabaseConnection({ url: url.toString(), poolMax: 5 });
    await migrate(database.db, {
      migrationsFolder: './drizzle',
      migrationsSchema: 'drizzle',
      migrationsTable: '__drizzle_migrations',
    });
    app = await buildTestApp(database, { RATE_LIMIT_ENABLED: 'false' });
  });

  afterAll(async () => {
    await app?.close();
    await database?.close();
    await onServer(`drop database if exists ${name} with (force)`);
  });

  it('loads every scenario into an empty database and refuses to run twice', async () => {
    await expect(seedDemoData(app)).resolves.toEqual({
      carriers: 4,
      orders: 17,
      quotations: 13,
      shipments: 11,
      trackingEvents: 25,
      occurrences: 5,
    });
    await expect(seedDemoData(app)).rejects.toThrow('already has data');
    // Well over a hundred requests against a real database: too slow for the 5 s default.
  }, 30_000);
});
