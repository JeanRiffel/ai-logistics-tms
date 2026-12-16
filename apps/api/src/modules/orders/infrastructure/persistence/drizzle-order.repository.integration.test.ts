import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  createDatabaseConnection,
  type DatabaseConnection,
} from '../../../../shared/database/database.js';
import { describeWithDatabase, testDatabaseUrl } from '../../../../testing/test-database.js';
import { Order } from '../../domain/order.js';
import { measuredItem, receiveInput, unmeasuredItem } from '../../testing/order-fixtures.js';
import { createDrizzleOrderRepository } from './drizzle-order.repository.js';

const ID_A = '6f1c1d4e-0000-4000-8000-00000000000a';
const ID_B = '6f1c1d4e-0000-4000-8000-00000000000b';
const T1 = new Date('2026-12-02T10:00:00.456Z');

describeWithDatabase('Drizzle order repository (PostgreSQL)', () => {
  let connection: DatabaseConnection;
  let repository: ReturnType<typeof createDrizzleOrderRepository>;

  beforeAll(async () => {
    connection = createDatabaseConnection({ url: testDatabaseUrl as string, poolMax: 2 });
    await migrate(connection.db, {
      migrationsFolder: './drizzle',
      migrationsSchema: 'drizzle',
      migrationsTable: '__drizzle_migrations',
    });
    repository = createDrizzleOrderRepository(connection.db);
  });

  beforeEach(async () => {
    await connection.db.execute(sql`truncate table orders.orders`);
  });

  afterAll(async () => {
    await connection.close();
  });

  it('stores and reads back an order, keeping nested data and millisecond timestamps', async () => {
    const order = Order.receive(receiveInput({ id: ID_A, items: [measuredItem, unmeasuredItem] }));
    await repository.add(order);

    expect((await repository.findById(ID_A))?.snapshot()).toEqual(order.snapshot());
    expect((await repository.findBySourceReference('manual', 'PED-1'))?.snapshot().id).toBe(ID_A);
    expect(await repository.findById(ID_B)).toBeNull();
  });

  it('reports a duplicate source and reference as ORDER_ALREADY_EXISTS', async () => {
    await repository.add(Order.receive(receiveInput({ id: ID_A })));

    await expect(repository.add(Order.receive(receiveInput({ id: ID_B })))).rejects.toMatchObject({
      code: 'ORDER_ALREADY_EXISTS',
    });
  });

  it('saves status changes', async () => {
    const order = Order.receive(receiveInput({ id: ID_A }));
    await repository.add(order);
    order.cancel(T1);
    await repository.save(order);

    const stored = (await repository.findById(ID_A))?.snapshot();
    expect(stored).toMatchObject({ status: 'cancelled', updatedAt: T1 });
  });

  it('lists newest first with status filter, pagination and total', async () => {
    const older = Order.receive(receiveInput({ id: ID_A, externalReference: 'A' }));
    const newer = Order.receive(receiveInput({ id: ID_B, externalReference: 'B', now: T1 }));
    await repository.add(older);
    await repository.add(newer);
    newer.cancel(T1);
    await repository.save(newer);

    const all = await repository.list({ limit: 10, offset: 0 });
    expect(all.items.map((o) => o.id)).toEqual([ID_B, ID_A]);
    expect(all.total).toBe(2);
    expect((await repository.list({ limit: 1, offset: 1 })).items.map((o) => o.id)).toEqual([ID_A]);
    const cancelled = await repository.list({ status: 'cancelled', limit: 10, offset: 0 });
    expect([cancelled.total, cancelled.items[0]?.id]).toEqual([1, ID_B]);
  });

  it('lets exactly one of two concurrent changes win', async () => {
    await repository.add(Order.receive(receiveInput({ id: ID_A })));
    const first = (await repository.findById(ID_A)) as Order;
    const second = (await repository.findById(ID_A)) as Order;
    first.cancel(T1);
    second.markShipped(T1);

    const results = await Promise.allSettled([repository.save(first), repository.save(second)]);

    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { code: 'CONCURRENT_MODIFICATION' },
    });
    const winner = results[0].status === 'fulfilled' ? first : second;
    expect((await repository.findById(ID_A))?.snapshot()).toEqual(winner.snapshot());
  });
  it('summarizes over every order: statuses present, and received in [from, to)', async () => {
    const DAY = {
      from: new Date('2026-12-16T03:00:00.000Z'),
      to: new Date('2026-12-17T03:00:00.000Z'),
    };
    expect(await repository.summarize(DAY)).toEqual({ byStatus: {}, received: 0 });

    const at = (n: number, iso: string, overrides = {}) =>
      repository.add(
        Order.receive(
          receiveInput({
            id: `6f1c1d4e-0000-4000-8000-00000000010${n}`,
            externalReference: `PED-${n}`,
            now: new Date(iso),
            ...overrides,
          }),
        ),
      );
    await at(1, '2026-12-16T02:59:59.999Z');
    await at(2, '2026-12-16T03:00:00.000Z');
    await at(3, '2026-12-17T02:59:59.999Z', { items: [unmeasuredItem] });
    await at(4, '2026-12-17T03:00:00.000Z');

    expect(await repository.summarize(DAY)).toEqual({
      byStatus: { ready_to_ship: 3, pending_data: 1 },
      received: 2,
    });
  });
});
