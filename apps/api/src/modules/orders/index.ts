import { requirePermission } from '../../shared/application/authorization.js';
import type { CallerContext } from '../../shared/application/caller-context.js';
import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type {
  TransactionContext,
  TransactionRunner,
} from '../../shared/application/transaction.js';
import type { Database } from '../../shared/database/database.js';
import { createTransactionRunner } from '../../shared/database/transaction.js';
import {
  makeHoldOrderForShipment,
  makeMarkOrderShipped,
  makeOrderUseCases,
  type OrderCancellationHandler,
} from './application/order-use-cases.js';
import type { OrderRepository } from './domain/order.repository.js';
import { ordersRoutes } from './http/orders.routes.js';
import { createDrizzleOrderRepository } from './infrastructure/persistence/drizzle-order.repository.js';

/** What other modules may know about an order. A copy, never the domain entity. */
export interface OrderSummary {
  id: string;
  status: 'received' | 'pending_data' | 'ready_to_ship' | 'shipped' | 'cancelled';
  recipient: { name: string; document: string; email: string | null; phone: string | null };
  deliveryAddress: {
    street: string;
    number: string;
    complement: string | null;
    district: string;
    city: string;
    state: string;
    cep: string;
  };
  items: {
    sku: string;
    description: string;
    quantity: number;
    unitValueCents: number;
    weightGrams: number | null;
    lengthMm: number | null;
    widthMm: number | null;
    heightMm: number | null;
  }[];
  declaredValueCents: number;
}

/** Public API for in-process use by other modules (Freight, Shipments, ...). */
export interface OrdersApi {
  /** Resolves an order by id, or `null` when it does not exist. */
  findOrder(caller: CallerContext, id: string): Promise<OrderSummary | null>;
  /**
   * Marks a `ready_to_ship` order as shipped. Throws `NotFoundError`, or a business rule error
   * `ORDER_NOT_READY_TO_SHIP` for any other status. With `tx`, the order is read and written in
   * the caller's transaction (ADR-005).
   */
  markShipped(caller: CallerContext, id: string, tx?: TransactionContext): Promise<void>;
  /**
   * Keeps a `ready_to_ship` order from changing until `tx` ends, to create a shipment for it
   * (ADR-006). Errors as `markShipped`; changes no order data.
   */
  holdForShipment(caller: CallerContext, id: string, tx: TransactionContext): Promise<void>;
}

export interface OrdersApiOptions {
  db: Database;
  /** Replaces the PostgreSQL adapter. Used by tests to avoid I/O. */
  repository?: OrderRepository;
}

export interface OrdersModuleOptions extends OrdersApiOptions {
  /** Runs inside the transaction that cancels an order (ADR-006). */
  onCancel: OrderCancellationHandler;
  /** Replaces the PostgreSQL transaction runner, together with `repository`. */
  runInTransaction?: TransactionRunner;
}

function buildDeps(options: OrdersApiOptions) {
  return {
    orders: options.repository ?? createDrizzleOrderRepository(options.db),
    newId: randomUUID,
    now: () => new Date(),
  };
}

export function createOrdersApi(options: OrdersApiOptions): OrdersApi {
  const deps = buildDeps(options);
  return {
    async findOrder(caller, id) {
      requirePermission(caller, 'orders:read');
      const order = await deps.orders.findById(id);
      if (!order) return null;
      const {
        id: orderId,
        status,
        recipient,
        deliveryAddress,
        items,
        declaredValueCents,
      } = order.snapshot();
      return { id: orderId, status, recipient, deliveryAddress, items, declaredValueCents };
    },
    markShipped: makeMarkOrderShipped(deps),
    holdForShipment: makeHoldOrderForShipment(deps),
  };
}

/** Module entry point: wires the module's dependencies and mounts its HTTP adapter. */
export const ordersModule: FastifyPluginAsyncZod<OrdersModuleOptions> = async (app, options) => {
  const useCases = makeOrderUseCases({
    ...buildDeps(options),
    onCancel: options.onCancel,
    runInTransaction: options.runInTransaction ?? createTransactionRunner(options.db),
  });
  await app.register(ordersRoutes, { useCases });
};

export type { OrderCancellationHandler } from './application/order-use-cases.js';
export type { OrderRepository } from './domain/order.repository.js';
