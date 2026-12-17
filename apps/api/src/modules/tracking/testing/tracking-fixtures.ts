import type { CarrierSummary } from '../../carriers/index.js';
import type { ProgressStatus, ShipmentSummary } from '../../shipments/index.js';
import { BusinessRuleViolationError } from '../../../shared/errors/application-error.js';
import type { TrackingEventInput } from '../domain/tracking-event.js';

export const T0 = new Date('2026-12-01T10:00:00.000Z');
export const HOUR = 60 * 60 * 1000;

export const CARRIER_ID = '6f1c1d4e-0000-4000-8000-0000000000c1';
export const SHIPMENT_ID = '6f1c1d4e-0000-4000-8000-0000000000d1';
export const ORDER_ID = '6f1c1d4e-0000-4000-8000-0000000000a0';
export const TRACKING_CODE = 'BR123456789';

export function shipmentSummary(overrides: Partial<ShipmentSummary> = {}): ShipmentSummary {
  return {
    id: SHIPMENT_ID,
    orderId: ORDER_ID,
    carrierId: CARRIER_ID,
    trackingCode: TRACKING_CODE,
    status: 'dispatched',
    ...overrides,
  };
}

export function carrierSummary(): CarrierSummary {
  return {
    id: CARRIER_ID,
    legalName: 'Rapido Transportes Ltda',
    tradeName: 'Rapido',
    cnpj: '11222333000181',
    active: true,
  };
}

export function eventInput(overrides: Partial<TrackingEventInput> = {}): TrackingEventInput {
  return {
    carrierId: CARRIER_ID,
    trackingCode: TRACKING_CODE,
    carrierStatus: 'In transit',
    occurredAt: new Date(T0.getTime() + HOUR),
    location: 'São Paulo/SP',
    source: 'mock',
    rawReference: 'mock:evt-1',
    ...overrides,
  };
}

/** Fake of the public Shipments API that follows its transition rules closely enough for tests. */
export class FakeShipments {
  readonly advanced: { id: string; to: ProgressStatus }[] = [];
  /** The carrier time handed over with each applied move, in the same order as `advanced`. */
  readonly advancedAt: Date[] = [];
  private readonly byId = new Map<string, ShipmentSummary>();

  constructor(shipments: ShipmentSummary[] = [shipmentSummary()]) {
    for (const s of shipments) this.byId.set(s.id, s);
  }

  findShipment = (_caller: unknown, id: string) => Promise.resolve(this.byId.get(id) ?? null);

  findShipmentByTrackingCode = (_caller: unknown, carrierId: string, trackingCode: string) =>
    Promise.resolve(
      [...this.byId.values()].find(
        (s) => s.carrierId === carrierId && s.trackingCode === trackingCode,
      ) ?? null,
    );

  advanceShipment = (_caller: unknown, id: string, to: ProgressStatus, occurredAt: Date) => {
    const shipment = this.byId.get(id);
    const allowed: Record<string, string[]> = {
      dispatched: ['in_transit', 'out_for_delivery', 'delivered', 'returning', 'returned', 'lost'],
      in_transit: ['out_for_delivery', 'delivered', 'returning', 'returned', 'lost'],
      out_for_delivery: ['delivered', 'returning', 'returned'],
      returning: ['returned'],
    };
    if (!shipment || !allowed[shipment.status]?.includes(to)) {
      return Promise.reject(
        new BusinessRuleViolationError('invalid', { code: 'SHIPMENT_INVALID_TRANSITION' }),
      );
    }
    this.byId.set(id, { ...shipment, status: to });
    this.advanced.push({ id, to });
    this.advancedAt.push(occurredAt);
    return Promise.resolve();
  };
}
