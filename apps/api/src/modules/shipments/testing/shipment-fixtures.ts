import type { CarrierSummary } from '../../carriers/index.js';
import type { QuotationSummary } from '../../freight/index.js';
import type { OrderSummary } from '../../orders/index.js';
import type { CreateShipmentInput } from '../domain/shipment.js';

// A Tuesday, so business-day arithmetic is easy to follow.
export const T0 = new Date('2026-12-01T10:00:00.000Z');
export const HOUR = 60 * 60 * 1000;

export const ORDER_ID = '6f1c1d4e-0000-4000-8000-0000000000a0';
export const QUOTATION_ID = '6f1c1d4e-0000-4000-8000-0000000000b0';
export const QUOTE_ID = '6f1c1d4e-0000-4000-8000-0000000000b1';
export const CARRIER_ID = '6f1c1d4e-0000-4000-8000-0000000000c1';
export const SHIPMENT_ID = '6f1c1d4e-0000-4000-8000-0000000000d1';

export function shipmentInput(overrides: Partial<CreateShipmentInput> = {}): CreateShipmentInput {
  return {
    id: SHIPMENT_ID,
    orderId: ORDER_ID,
    quotationId: QUOTATION_ID,
    quoteId: QUOTE_ID,
    carrierId: CARRIER_ID,
    carrierName: 'Rapido',
    serviceCode: 'standard',
    serviceName: 'Standard',
    parcel: { weightGrams: 600, lengthMm: 200, widthMm: 100, heightMm: 100 },
    destination: {
      recipientName: 'Maria Silva',
      street: 'Av. Paulista',
      number: '1000',
      complement: null,
      district: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
      cep: '01310100',
    },
    agreedPriceCents: 2500,
    promisedBy: new Date('2026-12-04T10:00:00.000Z'),
    now: T0,
    ...overrides,
  };
}

export function orderSummary(overrides: Partial<OrderSummary> = {}): OrderSummary {
  return {
    id: ORDER_ID,
    status: 'ready_to_ship',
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
    items: [],
    declaredValueCents: 10000,
    ...overrides,
  };
}

export function carrierSummary(overrides: Partial<CarrierSummary> = {}): CarrierSummary {
  return {
    id: CARRIER_ID,
    legalName: 'Rapido Transportes Ltda',
    tradeName: 'Rapido',
    cnpj: '11222333000181',
    active: true,
    ...overrides,
  };
}

export function quotationSummary(overrides: Partial<QuotationSummary> = {}): QuotationSummary {
  return {
    id: QUOTATION_ID,
    orderId: ORDER_ID,
    status: 'selected',
    request: {
      destinationCep: '01310100',
      weightGrams: 600,
      lengthMm: 200,
      widthMm: 100,
      heightMm: 100,
      declaredValueCents: 10000,
    },
    selectedQuote: {
      quoteId: QUOTE_ID,
      carrierId: CARRIER_ID,
      serviceCode: 'standard',
      serviceName: 'Standard',
      priceCents: 2500,
      leadTimeBusinessDays: 3,
      validUntil: new Date(T0.getTime() + 24 * HOUR),
    },
    ...overrides,
  };
}
