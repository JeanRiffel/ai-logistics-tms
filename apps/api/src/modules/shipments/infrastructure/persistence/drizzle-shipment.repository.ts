import { and, count, desc, eq, gte, lt, notInArray, sql } from 'drizzle-orm';
import type { Period } from '../../../../shared/application/period.js';
import { ConcurrentModificationError } from '../../../../shared/errors/application-error.js';
import type { Database } from '../../../../shared/database/database.js';
import { executorFor } from '../../../../shared/database/transaction.js';
import { shipmentAlreadyActive, trackingCodeAlreadyUsed } from '../../domain/shipment-errors.js';
import { FINAL_STATUSES, Shipment } from '../../domain/shipment.js';
import type {
  ListShipmentsCriteria,
  ShipmentCounts,
  ShipmentPage,
  ShipmentRepository,
} from '../../domain/shipment.repository.js';
import { shipments } from './shipments.schema.js';

const UNIQUE_VIOLATION = '23505';

function isUniqueViolation(error: unknown): boolean {
  // postgres.js exposes the SQLSTATE as `code`; Drizzle may wrap it and keep it in `cause`.
  for (let current = error; current instanceof Error; current = current.cause) {
    if ((current as { code?: unknown }).code === UNIQUE_VIOLATION) return true;
  }
  return false;
}

export function createDrizzleShipmentRepository(db: Database): ShipmentRepository {
  return {
    async add(shipment, tx) {
      try {
        await executorFor(db, tx).insert(shipments).values(shipment.snapshot());
      } catch (error) {
        if (isUniqueViolation(error)) throw shipmentAlreadyActive();
        throw error;
      }
    },

    async save(shipment, tx) {
      const { id, status, trackingCode, dispatchedAt, deliveredAt, updatedAt, version } =
        shipment.snapshot();
      let updated: { id: string }[];
      try {
        updated = await executorFor(db, tx)
          .update(shipments)
          .set({ status, trackingCode, dispatchedAt, deliveredAt, updatedAt, version: version + 1 })
          .where(and(eq(shipments.id, id), eq(shipments.version, version)))
          .returning({ id: shipments.id });
      } catch (error) {
        if (isUniqueViolation(error)) throw trackingCodeAlreadyUsed();
        throw error;
      }
      if (updated.length === 0) throw new ConcurrentModificationError('shipment');
      shipment.markSaved();
    },

    async findById(id) {
      const [row] = await db.select().from(shipments).where(eq(shipments.id, id)).limit(1);
      return row ? Shipment.restore(row) : null;
    },

    async findActiveByOrderId(orderId, tx) {
      const [row] = await executorFor(db, tx)
        .select()
        .from(shipments)
        .where(
          and(eq(shipments.orderId, orderId), notInArray(shipments.status, [...FINAL_STATUSES])),
        )
        .limit(1);
      return row ? Shipment.restore(row) : null;
    },

    async findByTrackingCode(carrierId, trackingCode) {
      const [row] = await db
        .select()
        .from(shipments)
        .where(and(eq(shipments.carrierId, carrierId), eq(shipments.trackingCode, trackingCode)))
        .limit(1);
      return row ? Shipment.restore(row) : null;
    },

    async list({ orderId, status, limit, offset }: ListShipmentsCriteria): Promise<ShipmentPage> {
      const where = and(
        orderId === undefined ? undefined : eq(shipments.orderId, orderId),
        status === undefined ? undefined : eq(shipments.status, status),
      );
      const [rows, [totals]] = await Promise.all([
        db
          .select()
          .from(shipments)
          .where(where)
          .orderBy(desc(shipments.createdAt), shipments.id)
          .limit(limit)
          .offset(offset),
        db.select({ total: count() }).from(shipments).where(where),
      ]);
      return { items: rows.map((row) => Shipment.restore(row)), total: totals?.total ?? 0 };
    },

    async summarize({ from, to }: Period): Promise<ShipmentCounts> {
      const [byStatus, [delivered]] = await Promise.all([
        db
          .select({ status: shipments.status, total: count() })
          .from(shipments)
          .groupBy(shipments.status),
        db
          .select({
            total: count(),
            onTime:
              sql<number>`count(*) filter (where ${shipments.deliveredAt} <= ${shipments.promisedBy})`.mapWith(
                Number,
              ),
          })
          .from(shipments)
          .where(and(gte(shipments.deliveredAt, from), lt(shipments.deliveredAt, to))),
      ]);
      return {
        byStatus: Object.fromEntries(byStatus.map((row) => [row.status, row.total])),
        delivered: { count: delivered?.total ?? 0, onTime: delivered?.onTime ?? 0 },
      };
    },
  };
}
