import { describe, it } from 'vitest';
import { expectPermission, type Operations } from '../../../testing/expect-permission.js';
import { runImmediately } from '../../../testing/immediate-transaction.js';
import { createOrdersApi } from '../index.js';
import { InMemoryOrderRepository } from '../testing/in-memory-order-repository.js';
import { makeOrderUseCases } from './order-use-cases.js';

describe('orders authorization', () => {
  const orders = new InMemoryOrderRepository();
  const useCases = makeOrderUseCases({
    orders,
    newId: () => 'id',
    now: () => new Date(),
    runInTransaction: runImmediately,
    onCancel: () => Promise.resolve(),
  });
  const api = createOrdersApi({ db: {} as never, repository: orders });

  it.each([
    ['createOrder', 'orders:write', (c) => useCases.createOrder(c, {} as never)],
    ['getOrder', 'orders:read', (c) => useCases.getOrder(c, 'x')],
    ['listOrders', 'orders:read', (c) => useCases.listOrders(c, { limit: 1, offset: 0 })],
    [
      'summarizeOrders',
      'orders:read',
      (c) => useCases.summarizeOrders(c, { from: new Date(0), to: new Date() }),
    ],
    ['cancelOrder', 'orders:write', (c) => useCases.cancelOrder(c, 'x')],
    ['markOrderShipped', 'orders:write', (c) => useCases.markOrderShipped(c, 'x')],
    ['findOrder', 'orders:read', (c) => api.findOrder(c, 'x')],
    ['markShipped', 'orders:write', (c) => api.markShipped(c, 'x')],
    ['holdForShipment', 'orders:write', (c) => api.holdForShipment(c, 'x', {} as never)],
  ] satisfies Operations)('%s takes %s', (_name, permission, operation) =>
    expectPermission(permission, operation),
  );
});
