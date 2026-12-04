import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  createDatabaseConnection,
  type DatabaseConnection,
} from '../../../../shared/database/database.js';
import { describeWithDatabase, testDatabaseUrl } from '../../../../testing/test-database.js';
import { Quotation } from '../../domain/quotation.js';
import { failure, HOUR, offer, ORDER_ID, request } from '../../testing/quotation-fixtures.js';
import { createDrizzleQuotationRepository } from './drizzle-quotation.repository.js';

const ID_A = '6f1c1d4e-0000-4000-8000-00000000000a';
const ID_B = '6f1c1d4e-0000-4000-8000-00000000000b';
const OTHER_ORDER = '6f1c1d4e-0000-4000-8000-0000000000a1';
const T0 = new Date('2026-12-01T10:00:00.123Z');
const T1 = new Date('2026-12-01T12:00:00.456Z');

function quotation(id: string, orderId: string, now: Date, withOffer = true) {
  const quotes = withOffer
    ? [offer({ validUntil: new Date(now.getTime() + 24 * HOUR) }), failure()]
    : [failure()];
  return Quotation.request({ id, orderId, request, quotes, now });
}

describeWithDatabase('Drizzle quotation repository (PostgreSQL)', () => {
  let connection: DatabaseConnection;
  let repository: ReturnType<typeof createDrizzleQuotationRepository>;

  beforeAll(async () => {
    connection = createDatabaseConnection({ url: testDatabaseUrl as string, poolMax: 2 });
    await migrate(connection.db, {
      migrationsFolder: './drizzle',
      migrationsSchema: 'drizzle',
      migrationsTable: '__drizzle_migrations',
    });
    repository = createDrizzleQuotationRepository(connection.db);
  });

  beforeEach(async () => {
    await connection.db.execute(sql`truncate table freight.quotations`);
  });

  afterAll(async () => {
    await connection.close();
  });

  it('stores and reads back a quotation with its quotes and validity instants', async () => {
    const created = quotation(ID_A, ORDER_ID, T0);
    await repository.add(created);

    expect((await repository.findById(ID_A))?.snapshot()).toEqual(created.snapshot());
    expect(await repository.findById(ID_B)).toBeNull();
  });

  it('saves the selection without touching the quotes', async () => {
    const created = quotation(ID_A, ORDER_ID, T0);
    await repository.add(created);
    const chosen = created.snapshot().quotes[0]!;
    created.select(chosen.id, T1);
    await repository.save(created);

    const stored = (await repository.findById(ID_A))?.snapshot();
    expect(stored).toMatchObject({ status: 'selected', selectedQuoteId: chosen.id, updatedAt: T1 });
    expect(stored?.quotes).toEqual(created.snapshot().quotes);
  });

  it('lists newest first with order and status filters, pagination and total', async () => {
    await repository.add(quotation(ID_A, ORDER_ID, T0));
    await repository.add(quotation(ID_B, OTHER_ORDER, T1, false));

    const all = await repository.list({ limit: 10, offset: 0 }, T1);
    expect(all.items.map((q) => q.id)).toEqual([ID_B, ID_A]);
    expect(all.total).toBe(2);
    expect(
      (await repository.list({ orderId: ORDER_ID, limit: 10, offset: 0 }, T1)).items.map(
        (q) => q.id,
      ),
    ).toEqual([ID_A]);
    expect(
      (await repository.list({ status: 'no_quote', limit: 10, offset: 0 }, T1)).items.map(
        (q) => q.id,
      ),
    ).toEqual([ID_B]);
    expect((await repository.list({ limit: 1, offset: 1 }, T1)).items.map((q) => q.id)).toEqual([
      ID_A,
    ]);
  });

  it('filters quoted and expired by quote validity at the given instant', async () => {
    const validUntil = new Date(T0.getTime() + 24 * HOUR);
    const later = new Date(validUntil.getTime() + HOUR);
    const ID_C = '6f1c1d4e-0000-4000-8000-00000000000c';
    const ID_D = '6f1c1d4e-0000-4000-8000-00000000000d';
    // A: its only offer ends at `validUntil`. B: one offer ends then, another an hour later.
    await repository.add(quotation(ID_A, ORDER_ID, T0));
    await repository.add(
      Quotation.request({
        id: ID_B,
        orderId: ORDER_ID,
        request,
        quotes: [offer({ validUntil }), offer({ validUntil: later }), failure()],
        now: T0,
      }),
    );
    // C: expiry already stored. D: no offer at all.
    const stored = quotation(ID_C, ORDER_ID, T0);
    await repository.add(stored);
    stored.expireIfDue(later);
    await repository.save(stored);
    await repository.add(quotation(ID_D, ORDER_ID, T0, false));

    const ids = async (status: 'quoted' | 'expired', at: Date) => {
      const page = await repository.list({ status, limit: 10, offset: 0 }, at);
      expect(page.total).toBe(page.items.length);
      return page.items.map((q) => q.id).sort();
    };
    const justBefore = new Date(validUntil.getTime() - 1);
    expect(await ids('quoted', justBefore)).toEqual([ID_A, ID_B]);
    expect(await ids('expired', justBefore)).toEqual([ID_C]);
    expect(await ids('quoted', validUntil)).toEqual([ID_B]);
    expect(await ids('expired', validUntil)).toEqual([ID_A, ID_C]);
    expect(await ids('quoted', later)).toEqual([]);
    expect(await ids('expired', later)).toEqual([ID_A, ID_B, ID_C]);
    const second = await repository.list({ status: 'expired', limit: 1, offset: 1 }, later);
    expect([second.total, second.items.length]).toEqual([3, 1]);
  });

  it('lets exactly one of two concurrent changes win', async () => {
    const created = Quotation.request({
      id: ID_A,
      orderId: ORDER_ID,
      request,
      quotes: [1, 2].map((n) =>
        offer({
          id: `6f1c1d4e-0000-4000-8000-0000000000e${n}`,
          validUntil: new Date(T0.getTime() + 24 * HOUR),
        }),
      ),
      now: T0,
    });
    await repository.add(created);
    const first = (await repository.findById(ID_A)) as Quotation;
    const second = (await repository.findById(ID_A)) as Quotation;
    first.select(first.snapshot().quotes[0]!.id, T1);
    second.select(second.snapshot().quotes[1]!.id, T1);

    const results = await Promise.allSettled([repository.save(first), repository.save(second)]);

    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { code: 'CONCURRENT_MODIFICATION' },
    });
    const winner = results[0].status === 'fulfilled' ? first : second;
    expect((await repository.findById(ID_A))?.snapshot()).toEqual(winner.snapshot());
  });
});
