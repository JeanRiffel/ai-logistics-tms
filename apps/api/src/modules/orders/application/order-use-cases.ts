import type { CallerContext } from '../../../shared/application/caller-context.js';
import { requirePermission } from '../../../shared/application/authorization.js';
import type { Period } from '../../../shared/application/period.js';
import type {
  TransactionContext,
  TransactionRunner,
} from '../../../shared/application/transaction.js';
import { NotFoundError } from '../../../shared/errors/application-error.js';
import { duplicateOrder } from '../domain/order-errors.js';
import { Order, type DeliveryAddress, type OrderItem, type Recipient } from '../domain/order.js';
import type {
  ListOrdersCriteria,
  OrderCounts,
  OrderPage,
  OrderRepository,
} from '../domain/order.repository.js';

/**
 * What else has to be cancelled with an order, in the same transaction (ADR-006). Orders only
 * declares it; the module that depends on Orders implements it.
 */
export type OrderCancellationHandler = (
  caller: CallerContext,
  orderId: string,
  tx: TransactionContext,
) => Promise<void>;

export interface OrderUseCaseDeps {
  orders: OrderRepository;
  newId: () => string;
  now: () => Date;
  runInTransaction: TransactionRunner;
  onCancel: OrderCancellationHandler;
}

export interface CreateOrderCommand {
  source: string;
  externalReference: string;
  recipient: Recipient;
  deliveryAddress: DeliveryAddress;
  items: OrderItem[];
  declaredValueCents: number;
}

export function makeCreateOrder({ orders, newId, now }: OrderUseCaseDeps) {
  return async (caller: CallerContext, command: CreateOrderCommand): Promise<Order> => {
    requirePermission(caller, 'orders:write');
    const order = Order.receive({ ...command, id: newId(), now: now() });
    if (await orders.findBySourceReference(order.source, order.externalReference)) {
      throw duplicateOrder();
    }
    // The adapter also reports a duplicate, which covers two requests racing past the check above.
    await orders.add(order);
    return order;
  };
}

export function makeGetOrder({ orders }: OrderUseCaseDeps) {
  return async (caller: CallerContext, id: string): Promise<Order> => {
    requirePermission(caller, 'orders:read');
    const order = await orders.findById(id);
    if (!order) throw new NotFoundError('Order', id);
    return order;
  };
}

export function makeListOrders({ orders }: OrderUseCaseDeps) {
  return async (caller: CallerContext, criteria: ListOrdersCriteria): Promise<OrderPage> => {
    requirePermission(caller, 'orders:read');
    return orders.list(criteria);
  };
}

/** Orders by status now, and how many were received in the period. */
export function makeSummarizeOrders({ orders }: Pick<OrderUseCaseDeps, 'orders'>) {
  return async (caller: CallerContext, received: Period): Promise<OrderCounts> => {
    requirePermission(caller, 'orders:read');
    return orders.summarize(received);
  };
}

/**
 * Cancels the order and whatever depends on it, or nothing. The order is written first, which locks
 * its row: no shipment can be created or dispatched for it until the transaction ends.
 */
export function makeCancelOrder({ orders, now, runInTransaction, onCancel }: OrderUseCaseDeps) {
  return async (caller: CallerContext, id: string): Promise<Order> => {
    requirePermission(caller, 'orders:write');
    return runInTransaction(async (tx) => {
      const order = await orders.findById(id, tx);
      if (!order) throw new NotFoundError('Order', id);
      order.cancel(now());
      await orders.save(order, tx);
      await onCancel(caller, order.id, tx);
      return order;
    });
  };
}

/**
 * Keeps a `ready_to_ship` order as it is while a shipment is created for it, in the caller's
 * transaction. Writing the unchanged order locks its row and bumps its version, so a concurrent
 * cancellation cannot miss the new shipment.
 */
export function makeHoldOrderForShipment({ orders }: Pick<OrderUseCaseDeps, 'orders'>) {
  return async (caller: CallerContext, id: string, tx: TransactionContext): Promise<void> => {
    requirePermission(caller, 'orders:write');
    const order = await orders.findById(id, tx);
    if (!order) throw new NotFoundError('Order', id);
    order.assertReadyToShip();
    await orders.save(order, tx);
  };
}

export function makeMarkOrderShipped({ orders, now }: Pick<OrderUseCaseDeps, 'orders' | 'now'>) {
  return async (caller: CallerContext, id: string, tx?: TransactionContext): Promise<void> => {
    requirePermission(caller, 'orders:write');
    const order = await orders.findById(id, tx);
    if (!order) throw new NotFoundError('Order', id);
    order.markShipped(now());
    await orders.save(order, tx);
  };
}

export type OrderUseCases = {
  createOrder: ReturnType<typeof makeCreateOrder>;
  getOrder: ReturnType<typeof makeGetOrder>;
  listOrders: ReturnType<typeof makeListOrders>;
  summarizeOrders: ReturnType<typeof makeSummarizeOrders>;
  cancelOrder: ReturnType<typeof makeCancelOrder>;
  markOrderShipped: ReturnType<typeof makeMarkOrderShipped>;
};

export function makeOrderUseCases(deps: OrderUseCaseDeps): OrderUseCases {
  return {
    createOrder: makeCreateOrder(deps),
    getOrder: makeGetOrder(deps),
    listOrders: makeListOrders(deps),
    summarizeOrders: makeSummarizeOrders(deps),
    cancelOrder: makeCancelOrder(deps),
    markOrderShipped: makeMarkOrderShipped(deps),
  };
}
