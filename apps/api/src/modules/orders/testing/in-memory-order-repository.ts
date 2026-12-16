import { contains, type Period } from '../../../shared/application/period.js';
import { ConcurrentModificationError } from '../../../shared/errors/application-error.js';
import { duplicateOrder } from '../domain/order-errors.js';
import { Order } from '../domain/order.js';
import type {
  ListOrdersCriteria,
  OrderCounts,
  OrderPage,
  OrderRepository,
} from '../domain/order.repository.js';

/** Test double with the same observable behavior as the PostgreSQL adapter. */
export class InMemoryOrderRepository implements OrderRepository {
  private readonly rows = new Map<string, Order>();

  add(order: Order): Promise<void> {
    const exists = [...this.rows.values()].some(
      (row) => row.source === order.source && row.externalReference === order.externalReference,
    );
    if (exists) return Promise.reject(duplicateOrder());
    this.rows.set(order.id, Order.restore(order.snapshot()));
    return Promise.resolve();
  }

  save(order: Order): Promise<void> {
    if (this.rows.get(order.id)?.snapshot().version !== order.snapshot().version) {
      return Promise.reject(new ConcurrentModificationError('order'));
    }
    order.markSaved();
    this.rows.set(order.id, Order.restore(order.snapshot()));
    return Promise.resolve();
  }

  findById(id: string): Promise<Order | null> {
    const row = this.rows.get(id);
    return Promise.resolve(row ? Order.restore(row.snapshot()) : null);
  }

  findBySourceReference(source: string, externalReference: string): Promise<Order | null> {
    const row = [...this.rows.values()].find(
      (candidate) =>
        candidate.source === source && candidate.externalReference === externalReference,
    );
    return Promise.resolve(row ? Order.restore(row.snapshot()) : null);
  }

  list({ status, limit, offset }: ListOrdersCriteria): Promise<OrderPage> {
    const matching = [...this.rows.values()]
      .filter((order) => status === undefined || order.status === status)
      .sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime() || a.id.localeCompare(b.id));
    return Promise.resolve({
      items: matching.slice(offset, offset + limit).map((o) => Order.restore(o.snapshot())),
      total: matching.length,
    });
  }

  summarize(received: Period): Promise<OrderCounts> {
    const counts: OrderCounts = { byStatus: {}, received: 0 };
    for (const order of this.rows.values()) {
      counts.byStatus[order.status] = (counts.byStatus[order.status] ?? 0) + 1;
      if (contains(received, order.receivedAt)) counts.received += 1;
    }
    return Promise.resolve(counts);
  }
}
