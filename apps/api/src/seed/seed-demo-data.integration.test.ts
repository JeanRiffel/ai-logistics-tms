import { randomUUID } from 'node:crypto';
import type { ListShipmentsResponse, TrackingTimeline } from '@tms/shared';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { AppInstance } from '../shared/http/types.js';
import { createDatabaseConnection, type DatabaseConnection } from '../shared/database/database.js';
import { buildSignedInTestApp, buildTestApp } from '../testing/build-test-app.js';
import { describeWithDatabase, testDatabaseUrl } from '../testing/test-database.js';
import { createTrackingSecretIssuer } from '../modules/carriers/index.js';
import { createInMemoryIdentityRepository, createUserAdmin } from '../modules/identity/index.js';
import { seedDemoData } from './seed-demo-data.js';
import { CALLER } from '../testing/callers.js';

// The seed needs an empty database while other integration tests share the test one, so it gets
// its own throwaway database on the same server.
describeWithDatabase('demo data seed', () => {
  const name = `seed_test_${randomUUID().replaceAll('-', '')}`;
  let database: DatabaseConnection;
  let app: AppInstance;
  let seedApp: AppInstance;
  const identity = createInMemoryIdentityRepository();
  const operator = { email: 'seed@example.com', password: 'a seed-only password' };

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
    app = await buildSignedInTestApp(database, { RATE_LIMIT_ENABLED: 'false' });
    seedApp = await buildTestApp(database, { RATE_LIMIT_ENABLED: 'false' }, { identity });
    await createUserAdmin({ db: database.db, repository: identity }).createUser(CALLER, {
      ...operator,
      name: 'Seed',
      role: 'admin',
    });
  });

  afterAll(async () => {
    await app?.close();
    await seedApp?.close();
    await database?.close();
    await onServer(`drop database if exists ${name} with (force)`);
  });

  // The key `buildTestApp` configures, so the app can open what is issued here.
  const issueSecret = () => {
    const issue = createTrackingSecretIssuer({
      db: database.db,
      trackingSecretKey: '11'.repeat(32),
    });
    return (carrierId: string) => issue(CALLER, carrierId);
  };

  const createUser = () => {
    const users = createUserAdmin({ db: database.db });
    return (input: Parameters<typeof users.createUser>[1]) => users.createUser(CALLER, input);
  };

  it('loads every scenario into an empty database and refuses to run twice', async () => {
    await expect(seedDemoData(seedApp, operator, issueSecret(), createUser())).resolves.toEqual({
      carriers: 4,
      orders: 17,
      quotations: 13,
      shipments: 11,
      trackingEvents: 25,
      occurrences: 5,
      users: 3,
    });
    await expect(seedDemoData(seedApp, operator, issueSecret(), createUser())).rejects.toThrow(
      'already has data',
    );

    // Every scenario ends in the status it stands for, with a timeline that starts after dispatch.
    const get = async <T>(url: string) => (await app.inject({ url: `/api/v1${url}` })).json<T>();
    const { items } = await get<ListShipmentsResponse>('/shipments?limit=100');
    const byStatus: Record<string, number> = {};
    for (const shipment of items) {
      byStatus[shipment.status] = (byStatus[shipment.status] ?? 0) + 1;
      const { events } = await get<TrackingTimeline>(`/shipments/${shipment.id}/tracking`);
      const instants = events.map((event) => Date.parse(event.occurredAt));
      if (instants.length === 0) continue;
      expect(instants[0]).toBeGreaterThanOrEqual(Date.parse(shipment.dispatchedAt!));
      expect(new Set(instants).size).toBe(instants.length);
    }
    expect(byStatus).toEqual({
      created: 1,
      cancelled: 1,
      dispatched: 1,
      in_transit: 2,
      out_for_delivery: 2,
      delivered: 2,
      returning: 1,
      lost: 1,
    });
    // Well over a hundred requests against a real database: too slow for the 5 s default.
  }, 30_000);
});
