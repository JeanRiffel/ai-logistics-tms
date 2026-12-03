import type { TransactionContext } from '../../../shared/application/transaction.js';
import { NotFoundError } from '../../../shared/errors/application-error.js';
import { duplicateOrder } from '../domain/order-errors.js';
import { Order, type DeliveryAddress, type OrderItem, type Recipient } from '../domain/order.js';
import type { ListOrdersCriteria, OrderPage, OrderRepository } from '../domain/order.repository.js';

export interface OrderUseCaseDeps {
  orders: OrderRepository;
  newId: () => string;
  now: () => Date;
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
  return async (command: CreateOrderCommand): Promise<Order> => {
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
  return async (id: string): Promise<Order> => {
    const order = await orders.findById(id);
    if (!order) throw new NotFoundError('Order', id);
    return order;
  };
}

export function makeListOrders({ orders }: OrderUseCaseDeps) {
  return (criteria: ListOrdersCriteria): Promise<OrderPage> => orders.list(criteria);
}

export function makeCancelOrder({ orders, now }: OrderUseCaseDeps) {
  return async (id: string): Promise<Order> => {
    const order = await orders.findById(id);
    if (!order) throw new NotFoundError('Order', id);
    order.cancel(now());
    await orders.save(order);
    return order;
  };
}

export function makeMarkOrderShipped({ orders, now }: OrderUseCaseDeps) {
  return async (id: string, tx?: TransactionContext): Promise<void> => {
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
  cancelOrder: ReturnType<typeof makeCancelOrder>;
  markOrderShipped: ReturnType<typeof makeMarkOrderShipped>;
};

export function makeOrderUseCases(deps: OrderUseCaseDeps): OrderUseCases {
  return {
    createOrder: makeCreateOrder(deps),
    getOrder: makeGetOrder(deps),
    listOrders: makeListOrders(deps),
    cancelOrder: makeCancelOrder(deps),
    markOrderShipped: makeMarkOrderShipped(deps),
  };
}
