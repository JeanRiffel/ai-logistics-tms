import type { Period } from '../../../shared/application/period.js';
import type { TransactionContext } from '../../../shared/application/transaction.js';
import type { Shipment, ShipmentStatus } from './shipment.js';

export interface ListShipmentsCriteria {
  orderId?: string | undefined;
  status?: ShipmentStatus | undefined;
  limit: number;
  offset: number;
}

export interface ShipmentPage {
  items: Shipment[];
  total: number;
}

/** Counts over all shipments; a status with no shipment is absent from `byStatus`. */
export interface ShipmentCounts {
  byStatus: Partial<Record<ShipmentStatus, number>>;
  /** Shipments delivered in the period, and of those, delivered at or before `promisedBy`. */
  delivered: { count: number; onTime: number };
}

/** Port implemented by the persistence adapter. */
export interface ShipmentRepository {
  /** Rejects with `ConflictError` (`SHIPMENT_ALREADY_ACTIVE`) when the order has an active shipment. */
  add(shipment: Shipment, tx?: TransactionContext): Promise<void>;
  /**
   * Persists status, tracking code, dates and `updatedAt`. Rejects with `ConflictError`
   * (`TRACKING_CODE_ALREADY_USED`) when the carrier already has that code.
   * Rejects with `ConcurrentModificationError` when the shipment changed since it was read.
   */
  save(shipment: Shipment, tx?: TransactionContext): Promise<void>;
  findById(id: string): Promise<Shipment | null>;
  /** The order's shipment that is not in a final status, if any. */
  findActiveByOrderId(orderId: string, tx?: TransactionContext): Promise<Shipment | null>;
  /** Resolves a shipment by the carrier-issued tracking code (unique per carrier). */
  findByTrackingCode(carrierId: string, trackingCode: string): Promise<Shipment | null>;
  list(criteria: ListShipmentsCriteria): Promise<ShipmentPage>;
  /** Counted in the database over every shipment, not from a page. */
  summarize(delivered: Period): Promise<ShipmentCounts>;
}
