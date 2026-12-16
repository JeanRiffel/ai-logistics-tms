import { contains, type Period } from '../../../shared/application/period.js';
import { ConcurrentModificationError } from '../../../shared/errors/application-error.js';
import { shipmentAlreadyActive, trackingCodeAlreadyUsed } from '../domain/shipment-errors.js';
import { isFinal, Shipment } from '../domain/shipment.js';
import type {
  ListShipmentsCriteria,
  ShipmentCounts,
  ShipmentPage,
  ShipmentRepository,
} from '../domain/shipment.repository.js';

const copy = (shipment: Shipment) => Shipment.restore(shipment.snapshot());

/** Test double with the same observable behavior as the PostgreSQL adapter. */
export class InMemoryShipmentRepository implements ShipmentRepository {
  private readonly rows = new Map<string, Shipment>();

  add(shipment: Shipment): Promise<void> {
    const active = [...this.rows.values()].some(
      (row) => row.orderId === shipment.orderId && !isFinal(row.status),
    );
    if (active && !isFinal(shipment.status)) return Promise.reject(shipmentAlreadyActive());
    this.rows.set(shipment.id, copy(shipment));
    return Promise.resolve();
  }

  save(shipment: Shipment): Promise<void> {
    if (this.rows.get(shipment.id)?.snapshot().version !== shipment.snapshot().version) {
      return Promise.reject(new ConcurrentModificationError('shipment'));
    }
    const code = shipment.trackingCode;
    const duplicate =
      code !== null &&
      [...this.rows.values()].some(
        (row) =>
          row.id !== shipment.id &&
          row.carrierId === shipment.carrierId &&
          row.trackingCode === code,
      );
    if (duplicate) return Promise.reject(trackingCodeAlreadyUsed());
    shipment.markSaved();
    this.rows.set(shipment.id, copy(shipment));
    return Promise.resolve();
  }

  findById(id: string): Promise<Shipment | null> {
    const row = this.rows.get(id);
    return Promise.resolve(row ? copy(row) : null);
  }

  findActiveByOrderId(orderId: string): Promise<Shipment | null> {
    const row = [...this.rows.values()].find((s) => s.orderId === orderId && !isFinal(s.status));
    return Promise.resolve(row ? copy(row) : null);
  }

  findByTrackingCode(carrierId: string, trackingCode: string): Promise<Shipment | null> {
    const row = [...this.rows.values()].find(
      (s) => s.carrierId === carrierId && s.trackingCode === trackingCode,
    );
    return Promise.resolve(row ? copy(row) : null);
  }

  list({ orderId, status, limit, offset }: ListShipmentsCriteria): Promise<ShipmentPage> {
    const matching = [...this.rows.values()]
      .filter((s) => orderId === undefined || s.orderId === orderId)
      .filter((s) => status === undefined || s.status === status)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id));
    return Promise.resolve({
      items: matching.slice(offset, offset + limit).map(copy),
      total: matching.length,
    });
  }

  summarize(delivered: Period): Promise<ShipmentCounts> {
    const counts: ShipmentCounts = { byStatus: {}, delivered: { count: 0, onTime: 0 } };
    for (const shipment of this.rows.values()) {
      const { status, deliveredAt, promisedBy } = shipment.snapshot();
      counts.byStatus[status] = (counts.byStatus[status] ?? 0) + 1;
      if (deliveredAt && contains(delivered, deliveredAt)) {
        counts.delivered.count += 1;
        if (deliveredAt <= promisedBy) counts.delivered.onTime += 1;
      }
    }
    return Promise.resolve(counts);
  }
}
