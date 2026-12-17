import { describe, it } from 'vitest';
import { expectPermission, type Operations } from '../../../testing/expect-permission.js';
import { runImmediately } from '../../../testing/immediate-transaction.js';
import { createShipmentsApi } from '../index.js';
import { InMemoryShipmentRepository } from '../testing/in-memory-shipment-repository.js';
import { makeShipmentUseCases } from './shipment-use-cases.js';

describe('shipments authorization', () => {
  const deps = {
    orders: {
      findOrder: () => Promise.resolve(null),
      markShipped: () => Promise.resolve(),
      holdForShipment: () => Promise.resolve(),
    },
    carriers: { findCarrier: () => Promise.resolve(null) },
    freight: { findQuotation: () => Promise.resolve(null) },
    runInTransaction: runImmediately,
  };
  const shipments = new InMemoryShipmentRepository();
  const useCases = makeShipmentUseCases({
    ...deps,
    shipments,
    newId: () => 'id',
    now: () => new Date(),
  });
  const api = createShipmentsApi({ ...deps, db: {} as never, repository: shipments });

  it.each([
    ['createShipment', 'shipments:write', (c) => useCases.createShipment(c, { quotationId: 'x' })],
    ['getShipment', 'shipments:read', (c) => useCases.getShipment(c, 'x')],
    ['listShipments', 'shipments:read', (c) => useCases.listShipments(c, { limit: 1, offset: 0 })],
    [
      'summarizeShipments',
      'shipments:read',
      (c) => useCases.summarizeShipments(c, { from: new Date(0), to: new Date() }),
    ],
    [
      'dispatchShipment',
      'shipments:write',
      (c) => useCases.dispatchShipment(c, { id: 'x', trackingCode: 'T' }),
    ],
    ['cancelShipment', 'shipments:write', (c) => useCases.cancelShipment(c, 'x')],
    [
      'advanceShipment',
      'tracking:write',
      (c) => useCases.advanceShipment(c, { id: 'x', to: 'lost', occurredAt: new Date() }),
    ],
    [
      'cancelShipmentOfOrder',
      'shipments:write',
      (c) => useCases.cancelShipmentOfOrder(c, 'x', {} as never),
    ],
    ['findShipment', 'shipments:read', (c) => api.findShipment(c, 'x')],
    [
      'findShipmentByTrackingCode',
      'shipments:read',
      (c) => api.findShipmentByTrackingCode(c, 'x', 'T'),
    ],
    ['cancelForOrder', 'shipments:write', (c) => api.cancelForOrder(c, 'x', {} as never)],
    [
      'API advanceShipment',
      'tracking:write',
      (c) => api.advanceShipment(c, 'x', 'lost', new Date()),
    ],
  ] satisfies Operations)('%s takes %s', (_name, permission, operation) =>
    expectPermission(permission, operation),
  );
});
