import type { Period } from '../../../shared/application/period.js';
import type { TransactionContext } from '../../../shared/application/transaction.js';
import type { Order, OrderStatus } from './order.js';

export interface ListOrdersCriteria {
  status?: OrderStatus | undefined;
  limit: number;
  offset: number;
}

export interface OrderPage {
  items: Order[];
  total: number;
}

/** Counts over all orders; a status with no order is absent from `byStatus`. */
export interface OrderCounts {
  byStatus: Partial<Record<OrderStatus, number>>;
  /** Orders received in the period. */
  received: number;
}

/** Port implemented by the persistence adapter. */
export interface OrderRepository {
  /** Rejects with `ConflictError` (`ORDER_ALREADY_EXISTS`) when source + reference exist. */
  add(order: Order): Promise<void>;
  /**
   * Persists the order's status and `updatedAt`; nothing else changes after creation.
   * Rejects with `ConcurrentModificationError` when the order changed since it was read.
   */
  save(order: Order, tx?: TransactionContext): Promise<void>;
  findById(id: string, tx?: TransactionContext): Promise<Order | null>;
  findBySourceReference(source: string, externalReference: string): Promise<Order | null>;
  list(criteria: ListOrdersCriteria): Promise<OrderPage>;
  /** Counted in the database over every order, not from a page. */
  summarize(received: Period): Promise<OrderCounts>;
}
