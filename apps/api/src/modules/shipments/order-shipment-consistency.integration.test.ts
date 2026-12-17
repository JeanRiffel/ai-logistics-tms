import { randomUUID } from 'node:crypto';
import type { Carrier, Order, Quotation, Shipment } from '@tms/shared';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CARRIERS, ORDERS } from '../../seed/demo-data.js';
import {
  createDatabaseConnection,
  type DatabaseConnection,
} from '../../shared/database/database.js';
import type { AppInstance } from '../../shared/http/types.js';
import { buildSignedInTestApp } from '../../testing/build-test-app.js';
import { describeWithDatabase, testDatabaseUrl } from '../../testing/test-database.js';

// Dispatch, shipment creation and order cancellation write to Shipments and Orders in one
// transaction (ADR-005, ADR-006), so these run the whole application against PostgreSQL, in their
// own throwaway database.
describeWithDatabase('order and shipment consistency (PostgreSQL)', () => {
  const name = `dispatch_test_${randomUUID().replaceAll('-', '')}`;
  let url: string;
  let database: DatabaseConnection;
  let app: AppInstance;
  let sql: postgres.Sql;
  let seq = 0;

  async function onServer(statement: string) {
    const client = postgres(testDatabaseUrl!, { max: 1, onnotice: () => {} });
    await client.unsafe(statement);
    await client.end();
  }

  beforeAll(async () => {
    await onServer(`create database ${name}`);
    const target = new URL(testDatabaseUrl!);
    target.pathname = `/${name}`;
    url = target.toString();
    database = createDatabaseConnection({ url, poolMax: 5 });
    await migrate(database.db, {
      migrationsFolder: './drizzle',
      migrationsSchema: 'drizzle',
      migrationsTable: '__drizzle_migrations',
    });
    app = await buildSignedInTestApp(database, { RATE_LIMIT_ENABLED: 'false' });
    sql = postgres(url, { max: 2, onnotice: () => {} });
    for (const { active: _active, ...carrier } of CARRIERS.filter((c) => c.active)) {
      await post<Carrier>('/carriers', carrier);
    }
  });

  afterAll(async () => {
    await sql?.end();
    await app?.close();
    await database?.close();
    await onServer(`drop database if exists ${name} with (force)`);
  });

  const inject = (path: string, body?: object, target = app) =>
    target.inject({ method: 'POST', url: `/api/v1${path}`, ...(body && { payload: body }) });

  async function post<T>(path: string, body?: object): Promise<T> {
    const response = await inject(path, body);
    if (response.statusCode >= 300) throw new Error(`${path}: ${response.body}`);
    return response.json<T>();
  }

  /** A new `ready_to_ship` order with a selected quote and no shipment yet. */
  async function quotedOrder() {
    const request = { ...ORDERS[1]!.request, externalReference: `DISPATCH-${++seq}` };
    const order = await post<Order>('/orders', request);
    const quotation = await post<Quotation>('/quotations', { orderId: order.id });
    const quote = quotation.quotes.find((q) => q.rank === 1)!;
    await post(`/quotations/${quotation.id}/select`, { quoteId: quote.id });
    return { orderId: order.id, quotationId: quotation.id };
  }

  /** The same, with its `created` shipment. */
  async function createdShipment() {
    const { orderId, quotationId } = await quotedOrder();
    const shipment = await post<Shipment>('/shipments', { quotationId });
    return { orderId, shipmentId: shipment.id, trackingCode: `TRK-${seq}` };
  }

  const dispatch = (s: { shipmentId: string; trackingCode: string }, target = app) =>
    inject(`/shipments/${s.shipmentId}/dispatch`, { trackingCode: s.trackingCode }, target);

  async function statuses(s: { orderId: string; shipmentId: string }) {
    const [row] = await sql`
      select
        (select status from shipments.shipments where id = ${s.shipmentId}) as shipment,
        (select status from orders.orders where id = ${s.orderId}) as "order"`;
    return { ...row };
  }

  describe('when marking the order shipped fails', () => {
    it('stores nothing, and the same request succeeds afterwards', async () => {
      const target = await createdShipment();
      await sql.unsafe(`
        create function refuse_update() returns trigger language plpgsql
          as $$ begin raise exception 'forced failure'; end $$;
        create trigger refuse_update before update on orders.orders
          for each row execute function refuse_update()`);

      const failed = await dispatch(target);
      const afterFailure = await statuses(target);
      await sql.unsafe('drop function refuse_update cascade');
      const retried = await dispatch(target);

      expect(failed.statusCode).toBe(500);
      expect(afterFailure).toEqual({ shipment: 'created', order: 'ready_to_ship' });
      expect(retried.statusCode).toBe(200);
      expect(await statuses(target)).toEqual({ shipment: 'dispatched', order: 'shipped' });
    });
  });

  it('stores nothing when the order is cancelled while the dispatch is writing', async () => {
    const target = await createdShipment();
    const canceller = await sql.reserve();
    await canceller`begin`;
    await canceller`
      update orders.orders set status = 'cancelled', version = version + 1
      where id = ${target.orderId}`;

    // The dispatch still sees a ready order, then waits on the row the cancellation holds.
    const pending = dispatch(target).then((response) => response);
    await expect
      .poll(async () => {
        const waiting = await sql`
          select 1 from pg_stat_activity
          where datname = ${name} and wait_event_type = 'Lock'`;
        return waiting.length;
      })
      .toBeGreaterThan(0);
    await canceller`commit`;
    canceller.release();

    const response = await pending;
    expect(response.statusCode).toBe(409);
    expect(await statuses(target)).toEqual({ shipment: 'created', order: 'cancelled' });
  });

  const cancelOrder = (orderId: string) => inject(`/orders/${orderId}/cancel`, {});

  /** Makes every update of `table` fail while `work` runs. */
  async function refusingUpdates<T>(table: string, work: () => Promise<T>): Promise<T> {
    await sql.unsafe(`
      create function refuse_update() returns trigger language plpgsql
        as $$ begin raise exception 'forced failure'; end $$;
      create trigger refuse_update before update on ${table}
        for each row execute function refuse_update()`);
    try {
      return await work();
    } finally {
      await sql.unsafe('drop function refuse_update cascade');
    }
  }

  describe('cancelling an order', () => {
    it('cancels its open shipment with it', async () => {
      const target = await createdShipment();

      expect((await cancelOrder(target.orderId)).statusCode).toBe(200);

      expect(await statuses(target)).toEqual({ shipment: 'cancelled', order: 'cancelled' });
    });

    it('cancels neither when the shipment cannot be saved', async () => {
      const target = await createdShipment();

      const response = await refusingUpdates('shipments.shipments', () =>
        cancelOrder(target.orderId),
      );

      expect(response.statusCode).toBe(500);
      expect(await statuses(target)).toEqual({ shipment: 'created', order: 'ready_to_ship' });
    });

    it('refuses with 422, cancelling nothing, when the shipment is with the carrier', async () => {
      const target = await createdShipment();
      // Not reachable through the API: a dispatch also marks the order shipped.
      await sql`
        update shipments.shipments set status = 'dispatched', dispatched_at = now()
        where id = ${target.shipmentId}`;

      const response = await cancelOrder(target.orderId);

      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({ error: { code: 'SHIPMENT_INVALID_TRANSITION' } });
      expect(await statuses(target)).toEqual({ shipment: 'dispatched', order: 'ready_to_ship' });
    });

    it('never leaves an open shipment when a creation races with it', async () => {
      for (let attempt = 0; attempt < 15; attempt++) {
        const { orderId, quotationId } = await quotedOrder();

        const [created, cancelled] = await Promise.all([
          inject('/shipments', { quotationId }),
          cancelOrder(orderId),
        ]);

        // A refusal is a conflict or a business rule, never a crash.
        expect([200, 409]).toContain(cancelled.statusCode);
        expect([201, 409, 422]).toContain(created.statusCode);
        const [row] = await sql`
          select count(*)::int as open from shipments.shipments s
          join orders.orders o on o.id = s.order_id
          where o.id = ${orderId} and o.status = 'cancelled' and s.status <> 'cancelled'`;
        expect(row?.open).toBe(0);
      }
    }, 30_000);
  });

  it('never leaves a dispatched shipment with a cancelled order when both race', async () => {
    for (let attempt = 0; attempt < 15; attempt++) {
      const target = await createdShipment();

      const responses = await Promise.all([dispatch(target), cancelOrder(target.orderId)]);

      // Both lock the order before the shipment, so neither dies in a deadlock (500).
      expect(responses.map((r) => r.statusCode)).not.toContain(500);
      expect([
        { shipment: 'dispatched', order: 'shipped' },
        { shipment: 'cancelled', order: 'cancelled' },
      ]).toContainEqual(await statuses(target));
    }
  }, 30_000);

  it('needs no second connection while a transaction is open', async () => {
    const { quotationId } = await quotedOrder();
    // A query left outside the transaction would wait forever for the only connection.
    const single = createDatabaseConnection({ url, poolMax: 1 });
    const singleApp = await buildSignedInTestApp(single, { RATE_LIMIT_ENABLED: 'false' });
    try {
      const created = await inject('/shipments', { quotationId }, singleApp);
      expect(created.statusCode).toBe(201);
      const shipmentId = created.json<Shipment>().id;
      const dispatched = await dispatch({ shipmentId, trackingCode: 'TRK-SINGLE' }, singleApp);
      expect(dispatched.statusCode).toBe(200);
      const other = await createdShipment();
      expect((await inject(`/orders/${other.orderId}/cancel`, {}, singleApp)).statusCode).toBe(200);
    } finally {
      await singleApp.close();
      await single.close();
    }
  });
});
