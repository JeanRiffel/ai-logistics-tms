import { and, count, desc, eq, gte, lt } from 'drizzle-orm';
import type { Period } from '../../../../shared/application/period.js';
import { ConcurrentModificationError } from '../../../../shared/errors/application-error.js';
import type { Database } from '../../../../shared/database/database.js';
import { executorFor } from '../../../../shared/database/transaction.js';
import { duplicateOrder } from '../../domain/order-errors.js';
import { Order } from '../../domain/order.js';
import type {
  ListOrdersCriteria,
  OrderCounts,
  OrderPage,
  OrderRepository,
} from '../../domain/order.repository.js';
import { orders } from './orders.schema.js';

const UNIQUE_VIOLATION = '23505';

function isUniqueViolation(error: unknown): boolean {
  // postgres.js exposes the SQLSTATE as `code`; Drizzle may wrap it and keep it in `cause`.
  for (let current = error; current instanceof Error; current = current.cause) {
    if ((current as { code?: unknown }).code === UNIQUE_VIOLATION) return true;
  }
  return false;
}

export function createDrizzleOrderRepository(db: Database): OrderRepository {
  return {
    async add(order) {
      try {
        await db.insert(orders).values(order.snapshot());
      } catch (error) {
        if (isUniqueViolation(error)) throw duplicateOrder();
        throw error;
      }
    },

    async save(order, tx) {
      const { id, status, updatedAt, version } = order.snapshot();
      const updated = await executorFor(db, tx)
        .update(orders)
        .set({ status, updatedAt, version: version + 1 })
        .where(and(eq(orders.id, id), eq(orders.version, version)))
        .returning({ id: orders.id });
      if (updated.length === 0) throw new ConcurrentModificationError('order');
      order.markSaved();
    },

    async findById(id, tx) {
      const [row] = await executorFor(db, tx)
        .select()
        .from(orders)
        .where(eq(orders.id, id))
        .limit(1);
      return row ? Order.restore(row) : null;
    },

    async findBySourceReference(source, externalReference) {
      const [row] = await db
        .select()
        .from(orders)
        .where(and(eq(orders.source, source), eq(orders.externalReference, externalReference)))
        .limit(1);
      return row ? Order.restore(row) : null;
    },

    async list({ status, limit, offset }: ListOrdersCriteria): Promise<OrderPage> {
      const where = status === undefined ? undefined : eq(orders.status, status);
      const [rows, [totals]] = await Promise.all([
        db
          .select()
          .from(orders)
          .where(where)
          .orderBy(desc(orders.receivedAt), orders.id)
          .limit(limit)
          .offset(offset),
        db.select({ total: count() }).from(orders).where(where),
      ]);
      return { items: rows.map((row) => Order.restore(row)), total: totals?.total ?? 0 };
    },

    async summarize({ from, to }: Period): Promise<OrderCounts> {
      const [byStatus, [received]] = await Promise.all([
        db.select({ status: orders.status, total: count() }).from(orders).groupBy(orders.status),
        db
          .select({ total: count() })
          .from(orders)
          .where(and(gte(orders.receivedAt, from), lt(orders.receivedAt, to))),
      ]);
      return {
        byStatus: Object.fromEntries(byStatus.map((row) => [row.status, row.total])),
        received: received?.total ?? 0,
      };
    },
  };
}
