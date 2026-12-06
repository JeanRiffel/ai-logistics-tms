import type { Shipment } from '@tms/shared';

/** Fictitious data shared by the shipment tests. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const createdShipment: Shipment = {
  id: id(300),
  orderId: id(200),
  quotationId: id(100),
  quoteId: id(1),
  status: 'created',
  carrier: {
    id: id(10),
    name: 'Transportadora Demo',
    serviceCode: 'standard',
    serviceName: 'Standard',
  },
  parcel: { weightGrams: 900, lengthMm: 230, widthMm: 160, heightMm: 40 },
  destination: {
    recipientName: 'Cliente Demo',
    street: 'Avenida Paulista',
    number: '1000',
    complement: 'Sala 2',
    district: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
    cep: '01310100',
  },
  agreedPriceCents: 2590,
  promisedBy: '2026-01-15T12:00:00.000Z',
  trackingCode: null,
  dispatchedAt: null,
  deliveredAt: null,
  createdAt: '2026-01-10T12:00:00.000Z',
  updatedAt: '2026-01-10T12:00:00.000Z',
};

export const dispatchedShipment: Shipment = {
  ...createdShipment,
  status: 'dispatched',
  trackingCode: 'BR123456789',
  dispatchedAt: '2026-01-11T09:00:00.000Z',
  updatedAt: '2026-01-11T09:00:00.000Z',
};
