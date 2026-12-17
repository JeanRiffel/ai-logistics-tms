import { randomUUID } from 'node:crypto';
import type { Carrier, Order } from '@tms/shared';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTrackingSecretIssuer } from './modules/carriers/index.js';
import { signTrackingRequest } from './modules/tracking/index.js';
import { CARRIERS, ORDERS } from './seed/demo-data.js';
import { createDatabaseConnection, type DatabaseConnection } from './shared/database/database.js';
import type { AppInstance } from './shared/http/types.js';
import { buildSignedInTestApp } from './testing/build-test-app.js';
import { describeWithDatabase, testDatabaseUrl } from './testing/test-database.js';
import { CALLER } from './testing/callers.js';

// Values that pass a loose contract but that PostgreSQL (or the response schema) cannot hold. The
// in-memory adapters accept them, so these run the whole application against a real database.
describeWithDatabase('input the database cannot hold (PostgreSQL)', () => {
  const name = `limits_test_${randomUUID().replaceAll('-', '')}`;
  let database: DatabaseConnection;
  let app: AppInstance;
  let carrierId: string;
  let secret: string;
  let seq = 0;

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
    const { active: _active, ...carrier } = CARRIERS[0]!;
    carrierId = (await post('/carriers', carrier)).json<Carrier>().id;
    secret = await createTrackingSecretIssuer({
      db: database.db,
      trackingSecretKey: '11'.repeat(32), // as `buildTestApp` configures
    })(CALLER, carrierId);
  });

  afterAll(async () => {
    await app?.close();
    await database?.close();
    await onServer(`drop database if exists ${name} with (force)`);
  });

  const post = (path: string, body: object) =>
    app.inject({ method: 'POST', url: `/api/v1${path}`, payload: body });
  const report = (body: object) => {
    const rawBody = JSON.stringify(body);
    return app.inject({
      method: 'POST',
      url: '/api/v1/tracking/events',
      headers: signTrackingRequest({ carrierId, secret, rawBody }),
      payload: rawBody,
    });
  };
  const get = (path: string) => app.inject({ url: `/api/v1${path}` });

  const base = ORDERS[1]!.request;
  const order = (overrides: object = {}, item: object = {}) => ({
    ...base,
    externalReference: `LIMIT-${++seq}`,
    items: [{ ...base.items[0]!, ...item }],
    ...overrides,
  });

  const event = (overrides: object) => ({
    carrierId,
    trackingCode: 'NOPE',
    carrierStatus: 'In transit',
    occurredAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  });

  const occurrence = (overrides: object) => ({
    shipmentId: randomUUID(),
    type: 'other',
    severity: 'low',
    cause: 'cause',
    description: 'description',
    actor: 'operator',
    ...overrides,
  });

  async function expectRefused(response: ReturnType<typeof post>, path: string) {
    const { statusCode, body } = await response;
    expect({ statusCode, body }).toMatchObject({ statusCode: 400 });
    expect(JSON.parse(body)).toMatchObject({
      error: { code: 'VALIDATION_FAILED', details: [expect.objectContaining({ path })] },
    });
  }

  it.each([
    ['declared value', { declaredValueCents: 2_147_483_648 }, {}, 'body.declaredValueCents'],
    ['unit value', {}, { unitValueCents: 2_147_483_648 }, 'body.items.0.unitValueCents'],
    ['quantity', {}, { quantity: 10_000_000_000 }, 'body.items.0.quantity'],
    ['weight', {}, { weightGrams: 10_000_000_000 }, 'body.items.0.weightGrams'],
    ['length', {}, { lengthMm: 20_001 }, 'body.items.0.lengthMm'],
    ['NUL in source', { source: 'a\u0000b' }, {}, 'body.source'],
    [
      'NUL in a nested name',
      { recipient: { ...base.recipient, name: 'a\u0000' } },
      {},
      'body.recipient.name',
    ],
    [
      'lone surrogate',
      { recipient: { ...base.recipient, name: 'a\ud800' } },
      {},
      'body.recipient.name',
    ],
  ])('refuses an order with an invalid %s', async (_label, overrides, item, path) => {
    await expectRefused(post('/orders', order(overrides, item)), path);
  });

  it.each([
    ['year zero', { occurredAt: '0000-01-01T00:00:00Z' }, 'body.occurredAt'],
    ['a far future year', { occurredAt: '9999-01-01T00:00:00Z' }, 'body.occurredAt'],
    ['NUL in the status', { carrierStatus: 'a\u0000' }, 'body.carrierStatus'],
  ])('refuses a tracking event with %s', async (_label, overrides, path) => {
    await expectRefused(report(event(overrides)), path);
  });

  it('refuses NUL in occurrence texts and in query strings', async () => {
    await expectRefused(
      post('/occurrences', occurrence({ description: 'a\u0000' })),
      'body.description',
    );
    await expectRefused(
      post(`/occurrences/${randomUUID()}/notes`, { note: 'a\u0000', actor: 'operator' }),
      'body.note',
    );
    await expectRefused(get('/occurrences?assignee=%00'), 'querystring.assignee');
  });

  it('accepts accents and emoji, and the largest values', async () => {
    const response = await post(
      '/orders',
      order(
        { declaredValueCents: 2_147_483_647, recipient: { ...base.recipient, name: 'João 🚚' } },
        {
          quantity: 1,
          weightGrams: 1_000_000,
          lengthMm: 20_000,
          widthMm: 20_000,
          heightMm: 20_000,
        },
      ),
    );
    expect(response.statusCode).toBe(201);
    // The most expensive parcel still gets a price that can be stored and shipped.
    const quotation = await post('/quotations', { orderId: response.json<Order>().id });
    expect(quotation.statusCode).toBe(201);
    const quote = quotation.json().quotes.find((q: { rank: number }) => q.rank === 1);
    await post(`/quotations/${quotation.json().id}/select`, { quoteId: quote.id });
    expect((await post('/shipments', { quotationId: quotation.json().id })).statusCode).toBe(201);
  });

  it.each([
    ['too heavy', { quantity: 31, weightGrams: 1_000_000 }],
    ['too tall', { quantity: 101, heightMm: 200 }],
  ])('refuses to quote a parcel that is %s, storing nothing', async (_label, item) => {
    const created = (await post('/orders', order({}, item))).json<Order>();

    const response = await post('/quotations', { orderId: created.id });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ error: { code: 'PARCEL_TOO_LARGE' } });
    const listed = await get(`/quotations?orderId=${created.id}`);
    expect(listed.statusCode).toBe(200);
    expect(listed.json().total).toBe(0);
  });

  it('answers an absurd page offset without failing', async () => {
    const response = await get(`/orders?offset=${Number.MAX_SAFE_INTEGER}`);
    expect(response.statusCode).toBe(200);
  });
});
