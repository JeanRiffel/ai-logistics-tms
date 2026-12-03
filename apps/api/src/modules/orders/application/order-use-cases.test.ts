import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryOrderRepository } from '../testing/in-memory-order-repository.js';
import { receiveInput, T0 } from '../testing/order-fixtures.js';
import { makeOrderUseCases, type CreateOrderCommand } from './order-use-cases.js';

const { id: _id, now: _now, ...command } = receiveInput();

describe('order use cases', () => {
  let repository: InMemoryOrderRepository;
  let ids: string[];
  let useCases: ReturnType<typeof makeOrderUseCases>;

  beforeEach(() => {
    repository = new InMemoryOrderRepository();
    ids = ['6f1c1d4e-0000-4000-8000-000000000001', '6f1c1d4e-0000-4000-8000-000000000002'];
    useCases = makeOrderUseCases({
      orders: repository,
      newId: () => ids.shift() as string,
      now: () => T0,
    });
  });

  const create = (overrides: Partial<CreateOrderCommand> = {}) =>
    useCases.createOrder({ ...command, ...overrides });

  it('creates and retrieves an order', async () => {
    const created = await create();
    expect(created.id).toBe('6f1c1d4e-0000-4000-8000-000000000001');
    expect((await useCases.getOrder(created.id)).status).toBe('ready_to_ship');
  });

  it('rejects the same source and external reference twice', async () => {
    await create();
    await expect(create()).rejects.toMatchObject({ code: 'ORDER_ALREADY_EXISTS' });
  });

  it('accepts the same reference from another source', async () => {
    await create();
    await expect(create({ source: 'other' })).resolves.toBeDefined();
  });

  it('answers not found for an unknown order', async () => {
    await expect(useCases.getOrder('missing')).rejects.toMatchObject({ kind: 'not_found' });
    await expect(useCases.cancelOrder('missing')).rejects.toMatchObject({ kind: 'not_found' });
    await expect(useCases.markOrderShipped('missing')).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('lists with filter and pagination, newest first', async () => {
    const first = await create();
    useCases = makeOrderUseCases({
      orders: repository,
      newId: () => '6f1c1d4e-0000-4000-8000-000000000002',
      now: () => new Date(T0.getTime() + 1000),
    });
    const second = await create({ externalReference: 'PED-2' });
    await useCases.cancelOrder(first.id);

    const all = await useCases.listOrders({ limit: 10, offset: 0 });
    expect(all.items.map((o) => o.id)).toEqual([second.id, first.id]);
    expect(all.total).toBe(2);
    expect((await useCases.listOrders({ status: 'cancelled', limit: 10, offset: 0 })).total).toBe(
      1,
    );
    expect((await useCases.listOrders({ limit: 1, offset: 1 })).items.map((o) => o.id)).toEqual([
      first.id,
    ]);
  });

  it('persists cancellation and shipping', async () => {
    const order = await create();
    await useCases.markOrderShipped(order.id);
    expect((await useCases.getOrder(order.id)).status).toBe('shipped');
    await expect(useCases.cancelOrder(order.id)).rejects.toMatchObject({
      code: 'ORDER_NOT_CANCELLABLE',
    });
  });
});
