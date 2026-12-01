import type { ReceiveOrderInput } from '../domain/order.js';

export const T0 = new Date('2026-12-01T10:00:00.123Z');

export const measuredItem = {
  sku: 'SKU-1',
  description: 'Mouse',
  quantity: 2,
  unitValueCents: 5000,
  weightGrams: 300,
  lengthMm: 200,
  widthMm: 100,
  heightMm: 50,
};

export const unmeasuredItem = {
  ...measuredItem,
  sku: 'SKU-2',
  weightGrams: null,
  lengthMm: null,
  widthMm: null,
  heightMm: null,
};

export function receiveInput(overrides: Partial<ReceiveOrderInput> = {}): ReceiveOrderInput {
  return {
    id: '6f1c1d4e-0000-4000-8000-00000000000a',
    source: 'manual',
    externalReference: 'PED-1',
    recipient: { name: 'Maria Silva', document: '12345678901', email: null, phone: null },
    deliveryAddress: {
      street: 'Av. Paulista',
      number: '1000',
      complement: null,
      district: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
      cep: '01310100',
    },
    items: [{ ...measuredItem }],
    declaredValueCents: 10000,
    now: T0,
    ...overrides,
  };
}
