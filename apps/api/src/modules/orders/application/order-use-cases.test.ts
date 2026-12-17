import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TransactionContext } from '../../../shared/application/transaction.js';
import { runImmediately } from '../../../testing/immediate-transaction.js';
import type { OrderRepository } from '../domain/order.repository.js';
import { Order } from '../domain/order.js';
import { InMemoryOrderRepository } from '../testing/in-memory-order-repository.js';
import { receiveInput, T0 } from '../testing/order-fixtures.js';
import {
  makeHoldOrderForShipment,
  makeOrderUseCases,
  makeSummarizeOrders,
  type CreateOrderCommand,
  type OrderCancellationHandler,
} from './order-use-cases.js';
import { CALLER } from '../../../testing/callers.js';

const { id: _id, now: _now, ...command } = receiveInput();

describe('order use cases', () => {
  let repository: InMemoryOrderRepository;
  let ids: string[];
  let useCases: ReturnType<typeof makeOrderUseCases>;
  let onCancel: ReturnType<typeof vi.fn<OrderCancellationHandler>>;

  beforeEach(() => {
    repository = new InMemoryOrderRepository();
    ids = ['6f1c1d4e-0000-4000-8000-000000000001', '6f1c1d4e-0000-4000-8000-000000000002'];
    onCancel = vi.fn<OrderCancellationHandler>().mockResolvedValue(undefined);
    useCases = makeOrderUseCases({
      orders: repository,
      newId: () => ids.shift() as string,
      now: () => T0,
      runInTransaction: runImmediately,
      onCancel,
    });
  });

  const create = (overrides: Partial<CreateOrderCommand> = {}) =>
    useCases.createOrder(CALLER, { ...command, ...overrides });

  it('creates and retrieves an order', async () => {
    const created = await create();
    expect(created.id).toBe('6f1c1d4e-0000-4000-8000-000000000001');
    expect((await useCases.getOrder(CALLER, created.id)).status).toBe('ready_to_ship');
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
    await expect(useCases.getOrder(CALLER, 'missing')).rejects.toMatchObject({ kind: 'not_found' });
    await expect(useCases.cancelOrder(CALLER, 'missing')).rejects.toMatchObject({
      kind: 'not_found',
    });
    await expect(useCases.markOrderShipped(CALLER, 'missing')).rejects.toMatchObject({
      kind: 'not_found',
    });
  });

  it('lists with filter and pagination, newest first', async () => {
    const first = await create();
    useCases = makeOrderUseCases({
      orders: repository,
      newId: () => '6f1c1d4e-0000-4000-8000-000000000002',
      runInTransaction: runImmediately,
      onCancel,
      now: () => new Date(T0.getTime() + 1000),
    });
    const second = await create({ externalReference: 'PED-2' });
    await useCases.cancelOrder(CALLER, first.id);

    const all = await useCases.listOrders(CALLER, { limit: 10, offset: 0 });
    expect(all.items.map((o) => o.id)).toEqual([second.id, first.id]);
    expect(all.total).toBe(2);
    expect(
      (await useCases.listOrders(CALLER, { status: 'cancelled', limit: 10, offset: 0 })).total,
    ).toBe(1);
    expect(
      (await useCases.listOrders(CALLER, { limit: 1, offset: 1 })).items.map((o) => o.id),
    ).toEqual([first.id]);
  });

  it('persists cancellation and shipping', async () => {
    const order = await create();
    await useCases.markOrderShipped(CALLER, order.id);
    expect((await useCases.getOrder(CALLER, order.id)).status).toBe('shipped');
    await expect(useCases.cancelOrder(CALLER, order.id)).rejects.toMatchObject({
      code: 'ORDER_NOT_CANCELLABLE',
    });
  });

  it('cancels what depends on the order in the same transaction', async () => {
    const { id } = await create();
    const save = vi.spyOn<OrderRepository, 'save'>(repository, 'save');

    await useCases.cancelOrder(CALLER, id);

    expect(save.mock.calls[0]?.[1]).toBeDefined();
    expect(onCancel).toHaveBeenCalledWith(CALLER, id, save.mock.calls[0]?.[1]);
  });

  it('cancels nothing else when the order cannot be cancelled', async () => {
    const { id } = await create();
    await useCases.markOrderShipped(CALLER, id);

    await expect(useCases.cancelOrder(CALLER, id)).rejects.toMatchObject({
      code: 'ORDER_NOT_CANCELLABLE',
    });
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('lets a failing dependency reach the transaction and the caller', async () => {
    const { id } = await create();
    onCancel.mockRejectedValueOnce(new Error('shipments down'));

    await expect(useCases.cancelOrder(CALLER, id)).rejects.toThrow('shipments down');
  });

  it('holds only a ready_to_ship order, bumping its version and nothing else', async () => {
    const { id } = await create();
    const hold = makeHoldOrderForShipment({ orders: repository });
    const before = (await useCases.getOrder(CALLER, id)).snapshot();

    await hold(CALLER, id, {} as TransactionContext);

    expect((await useCases.getOrder(CALLER, id)).snapshot()).toEqual({
      ...before,
      version: before.version + 1,
    });
    await useCases.cancelOrder(CALLER, id);
    await expect(hold(CALLER, id, {} as TransactionContext)).rejects.toMatchObject({
      code: 'ORDER_NOT_READY_TO_SHIP',
    });
  });
});

describe('summarize orders', () => {
  it('counts orders by status and those received in [from, to)', async () => {
    const repository = new InMemoryOrderRepository();
    const at = (n: number, iso: string) =>
      repository.add(
        Order.receive(
          receiveInput({
            id: `6f1c1d4e-0000-4000-8000-00000000010${n}`,
            externalReference: `PED-${n}`,
            now: new Date(iso),
          }),
        ),
      );
    await at(1, '2026-12-15T23:59:59.999Z');
    await at(2, '2026-12-16T00:00:00.000Z');
    await at(3, '2026-12-17T00:00:00.000Z');

    const summarize = makeSummarizeOrders({ orders: repository });

    expect(
      await summarize(CALLER, {
        from: new Date('2026-12-16T00:00:00.000Z'),
        to: new Date('2026-12-17T00:00:00.000Z'),
      }),
    ).toEqual({ byStatus: { ready_to_ship: 3 }, received: 1 });
  });
});
