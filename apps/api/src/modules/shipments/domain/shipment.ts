import { ApplicationError } from '../../../shared/errors/application-error.js';
import { eventBeforeDispatch, invalidTransition } from './shipment-errors.js';

export type ShipmentStatus =
  | 'created'
  | 'dispatched'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'returning'
  | 'returned'
  | 'lost'
  | 'cancelled';

/** Statuses the carrier's progress can move a dispatched shipment to (reported by Tracking). */
export type ProgressStatus = Exclude<ShipmentStatus, 'created' | 'dispatched' | 'cancelled'>;

export const FINAL_STATUSES: readonly ShipmentStatus[] = [
  'delivered',
  'returned',
  'lost',
  'cancelled',
];

/**
 * Every allowed status change. Anything not listed is refused; final statuses have no way out.
 * Carriers do not report every step and reports arrive late, so after dispatch a shipment may jump
 * to any status further along its path, never backwards.
 */
const TRANSITIONS: Record<ShipmentStatus, readonly ShipmentStatus[]> = {
  created: ['dispatched', 'cancelled'],
  dispatched: ['in_transit', 'out_for_delivery', 'delivered', 'returning', 'returned', 'lost'],
  in_transit: ['out_for_delivery', 'delivered', 'returning', 'returned', 'lost'],
  out_for_delivery: ['delivered', 'returning', 'returned'],
  returning: ['returned'],
  delivered: [],
  returned: [],
  lost: [],
  cancelled: [],
};

export interface Parcel {
  weightGrams: number;
  lengthMm: number;
  widthMm: number;
  heightMm: number;
}

/** Copy of the delivery data, independent of the order from then on. */
export interface Destination {
  recipientName: string;
  street: string;
  number: string;
  complement: string | null;
  district: string;
  city: string;
  state: string;
  cep: string;
}

export interface ShipmentProps {
  id: string;
  orderId: string;
  quotationId: string;
  quoteId: string;
  carrierId: string;
  carrierName: string;
  serviceCode: string;
  serviceName: string;
  parcel: Parcel;
  destination: Destination;
  agreedPriceCents: number;
  promisedBy: Date;
  trackingCode: string | null;
  status: ShipmentStatus;
  dispatchedAt: Date | null;
  deliveredAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  /** Optimistic concurrency token: the stored version this object was read at. */
  version: number;
}

export type CreateShipmentInput = Omit<
  ShipmentProps,
  'status' | 'trackingCode' | 'dispatchedAt' | 'deliveredAt' | 'createdAt' | 'updatedAt' | 'version'
> & { now: Date };

function invalid(path: string, message: string): never {
  throw new ApplicationError('validation', message, { details: [{ path, message }] });
}

export function isFinal(status: ShipmentStatus): boolean {
  return FINAL_STATUSES.includes(status);
}

/**
 * The execution record of an order and its selected quote. Carrier, service, price and promised
 * date are copied from the quote and never change. It owns its lifecycle (not the event history,
 * which belongs to Tracking). Dispatch is recorded here; handing the parcel to the carrier is not.
 */
export class Shipment {
  private constructor(private props: ShipmentProps) {}

  static create(input: CreateShipmentInput): Shipment {
    const { now, ...data } = input;
    for (const [field, value] of Object.entries(data.parcel)) {
      if (!Number.isInteger(value) || value <= 0)
        invalid(`parcel.${field}`, 'Must be a positive integer');
    }
    if (!Number.isInteger(data.agreedPriceCents) || data.agreedPriceCents < 0) {
      invalid('agreedPriceCents', 'Must be an integer of centavos, zero or more');
    }
    if (!/^\d{8}$/.test(data.destination.cep)) invalid('destination.cep', 'Must be 8 digits');

    return new Shipment({
      ...data,
      parcel: { ...data.parcel },
      destination: { ...data.destination },
      trackingCode: null,
      status: 'created',
      dispatchedAt: null,
      deliveredAt: null,
      createdAt: now,
      updatedAt: now,
      version: 1,
    });
  }

  /** Rebuilds a shipment from stored data. Stored values were validated when they were written. */
  static restore(props: ShipmentProps): Shipment {
    return new Shipment({
      ...props,
      parcel: { ...props.parcel },
      destination: { ...props.destination },
    });
  }

  /** `created → dispatched`; the carrier-issued tracking code is mandatory. */
  dispatch(trackingCode: string, now: Date): void {
    this.assertCanBecome('dispatched');
    const code = trackingCode.trim();
    if (code.length === 0 || code.length > 100) {
      invalid('body.trackingCode', 'Must have 1 to 100 characters');
    }
    this.props = {
      ...this.props,
      status: 'dispatched',
      trackingCode: code,
      dispatchedAt: now,
      updatedAt: now,
    };
  }

  /**
   * Follows the carrier's progress after dispatch. `occurredAt` is when the carrier says it
   * happened; it becomes `deliveredAt` (set only on `delivered`) and cannot precede the dispatch.
   * `now` is when the platform applied it.
   */
  advance(to: ProgressStatus, occurredAt: Date, now: Date): void {
    this.assertCanBecome(to);
    if (occurredAt < (this.props.dispatchedAt as Date)) throw eventBeforeDispatch();
    this.props = {
      ...this.props,
      status: to,
      deliveredAt: to === 'delivered' ? occurredAt : null,
      updatedAt: now,
    };
  }

  /** Only a shipment that was not dispatched yet can be cancelled in an ordinary transition. */
  cancel(now: Date): void {
    this.assertCanBecome('cancelled');
    this.props = { ...this.props, status: 'cancelled', updatedAt: now };
  }

  private assertCanBecome(to: ShipmentStatus): void {
    if (!TRANSITIONS[this.props.status].includes(to))
      throw invalidTransition(this.props.status, to);
  }

  get id(): string {
    return this.props.id;
  }
  get orderId(): string {
    return this.props.orderId;
  }
  get carrierId(): string {
    return this.props.carrierId;
  }
  get trackingCode(): string | null {
    return this.props.trackingCode;
  }
  get status(): ShipmentStatus {
    return this.props.status;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }

  /** Called by the repository once the changes are stored. */
  markSaved(): void {
    this.props = { ...this.props, version: this.props.version + 1 };
  }

  snapshot(): ShipmentProps {
    return Shipment.restore(this.props).props;
  }
}
