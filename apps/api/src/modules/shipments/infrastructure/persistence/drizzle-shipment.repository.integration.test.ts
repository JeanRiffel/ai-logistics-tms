import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  createDatabaseConnection,
  type DatabaseConnection,
} from '../../../../shared/database/database.js';
import { describeWithDatabase, testDatabaseUrl } from '../../../../testing/test-database.js';
import { Shipment } from '../../domain/shipment.js';
import { CARRIER_ID, HOUR, ORDER_ID, shipmentInput } from '../../testing/shipment-fixtures.js';
import { createDrizzleShipmentRepository } from './drizzle-shipment.repository.js';

const ID_A = '6f1c1d4e-0000-4000-8000-00000000000a';
const ID_B = '6f1c1d4e-0000-4000-8000-00000000000b';
const OTHER_ORDER = '6f1c1d4e-0000-4000-8000-0000000000a1';
const OTHER_CARRIER = '6f1c1d4e-0000-4000-8000-0000000000c2';
const T0 = new Date('2026-12-01T10:00:00.123Z');
const T1 = new Date(T0.getTime() + HOUR + 333);

const shipment = (id: string, overrides = {}) =>
  Shipment.create(shipmentInput({ id, now: T0, ...overrides }));

describeWithDatabase('Drizzle shipment repository (PostgreSQL)', () => {
  let connection: DatabaseConnection;
  let repository: ReturnType<typeof createDrizzleShipmentRepository>;

  beforeAll(async () => {
    connection = createDatabaseConnection({ url: testDatabaseUrl as string, poolMax: 2 });
    await migrate(connection.db, {
      migrationsFolder: './drizzle',
      migrationsSchema: 'drizzle',
      migrationsTable: '__drizzle_migrations',
    });
    repository = createDrizzleShipmentRepository(connection.db);
  });

  beforeEach(async () => {
    await connection.db.execute(sql`truncate table shipments.shipments`);
  });

  afterAll(async () => {
    await connection.close();
  });

  it('stores and reads back a shipment, keeping nested data and millisecond timestamps', async () => {
    const created = shipment(ID_A);
    await repository.add(created);

    expect((await repository.findById(ID_A))?.snapshot()).toEqual(created.snapshot());
    expect(await repository.findById(ID_B)).toBeNull();
  });

  it('saves the lifecycle: dispatch, progress and delivery dates', async () => {
    const created = shipment(ID_A);
    await repository.add(created);
    created.dispatch('TRK-1', T0);
    await repository.save(created);
    created.advance('in_transit', T1, T1);
    created.advance('out_for_delivery', T1, T1);
    created.advance('delivered', T1, T1);
    await repository.save(created);

    expect((await repository.findById(ID_A))?.snapshot()).toMatchObject({
      status: 'delivered',
      trackingCode: 'TRK-1',
      dispatchedAt: T0,
      deliveredAt: T1,
      updatedAt: T1,
    });
  });

  it('allows one active shipment per order, and another once it is final', async () => {
    await repository.add(shipment(ID_A));
    await expect(repository.add(shipment(ID_B))).rejects.toMatchObject({
      code: 'SHIPMENT_ALREADY_ACTIVE',
    });
    expect((await repository.findActiveByOrderId(ORDER_ID))?.id).toBe(ID_A);

    const first = (await repository.findById(ID_A)) as Shipment;
    first.cancel(T1);
    await repository.save(first);

    expect(await repository.findActiveByOrderId(ORDER_ID)).toBeNull();
    await expect(repository.add(shipment(ID_B))).resolves.toBeUndefined();
  });

  it('keeps tracking codes unique per carrier only', async () => {
    const a = shipment(ID_A);
    const b = shipment(ID_B, { orderId: OTHER_ORDER });
    await repository.add(a);
    await repository.add(b);
    a.dispatch('TRK-1', T0);
    await repository.save(a);

    b.dispatch('TRK-1', T0);
    await expect(repository.save(b)).rejects.toMatchObject({ code: 'TRACKING_CODE_ALREADY_USED' });
  });

  it('finds a shipment by carrier and tracking code', async () => {
    const a = shipment(ID_A);
    await repository.add(a);
    a.dispatch('TRK-1', T0);
    await repository.save(a);

    expect((await repository.findByTrackingCode(CARRIER_ID, 'TRK-1'))?.id).toBe(ID_A);
    expect(await repository.findByTrackingCode(OTHER_CARRIER, 'TRK-1')).toBeNull();
    expect(await repository.findByTrackingCode(CARRIER_ID, 'TRK-2')).toBeNull();
  });

  it('allows the same tracking code for a different carrier', async () => {
    const a = shipment(ID_A);
    const b = shipment(ID_B, { orderId: OTHER_ORDER, carrierId: OTHER_CARRIER });
    await repository.add(a);
    await repository.add(b);
    a.dispatch('TRK-1', T0);
    b.dispatch('TRK-1', T0);

    await repository.save(a);
    await expect(repository.save(b)).resolves.toBeUndefined();
    expect(CARRIER_ID).not.toBe(OTHER_CARRIER);
  });

  it('lists newest first with filters, pagination and total', async () => {
    const older = shipment(ID_A);
    const newer = shipment(ID_B, { orderId: OTHER_ORDER, now: T1 });
    await repository.add(older);
    await repository.add(newer);
    newer.cancel(T1);
    await repository.save(newer);

    const all = await repository.list({ limit: 10, offset: 0 });
    expect(all.items.map((s) => s.id)).toEqual([ID_B, ID_A]);
    expect(all.total).toBe(2);
    expect(
      (await repository.list({ status: 'cancelled', limit: 10, offset: 0 })).items.map((s) => s.id),
    ).toEqual([ID_B]);
    expect(
      (await repository.list({ orderId: ORDER_ID, limit: 10, offset: 0 })).items.map((s) => s.id),
    ).toEqual([ID_A]);
    expect((await repository.list({ limit: 1, offset: 1 })).items.map((s) => s.id)).toEqual([ID_A]);
  });

  it('lets exactly one of two concurrent changes win', async () => {
    await repository.add(shipment(ID_A));
    const first = (await repository.findById(ID_A)) as Shipment;
    const second = (await repository.findById(ID_A)) as Shipment;
    first.dispatch('TRK-1', T1);
    second.cancel(T1);

    const results = await Promise.allSettled([repository.save(first), repository.save(second)]);

    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { code: 'CONCURRENT_MODIFICATION' },
    });
    const winner = results[0].status === 'fulfilled' ? first : second;
    expect((await repository.findById(ID_A))?.snapshot()).toEqual(winner.snapshot());
  });
  it('summarizes over every shipment: statuses present, and deliveries in [from, to) on time or late', async () => {
    const PERIOD = {
      from: new Date('2026-12-10T03:00:00.000Z'),
      to: new Date('2026-12-17T03:00:00.000Z'),
    };
    expect(await repository.summarize(PERIOD)).toEqual({
      byStatus: {},
      delivered: { count: 0, onTime: 0 },
    });

    const deliveredAt = async (n: number, iso?: string) => {
      const id = `6f1c1d4e-0000-4000-8000-00000000030${n}`;
      const entity = shipment(id, {
        orderId: id.replace('8000', '9000'),
        promisedBy: new Date('2026-12-12T12:00:00.000Z'),
      });
      entity.dispatch(`BR${n}`, T1);
      if (iso) entity.advance('delivered', new Date(iso), new Date(iso));
      await repository.add(entity);
    };
    await deliveredAt(1, '2026-12-10T02:59:59.999Z'); // before the period
    await deliveredAt(2, '2026-12-10T03:00:00.000Z'); // first instant, on time
    await deliveredAt(3, '2026-12-12T12:00:00.000Z'); // at promisedBy: on time
    await deliveredAt(4, '2026-12-12T12:00:00.001Z'); // late by a millisecond
    await deliveredAt(5, '2026-12-17T03:00:00.000Z'); // first instant after the period
    await deliveredAt(6); // dispatched only

    expect(await repository.summarize(PERIOD)).toEqual({
      byStatus: { delivered: 5, dispatched: 1 },
      delivered: { count: 3, onTime: 2 },
    });
  });
});
