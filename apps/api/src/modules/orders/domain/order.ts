import { ApplicationError } from '../../../shared/errors/application-error.js';
import { orderNotCancellable, orderNotReadyToShip } from './order-errors.js';

export type OrderStatus = 'received' | 'pending_data' | 'ready_to_ship' | 'shipped' | 'cancelled';

export interface Recipient {
  name: string;
  /** CPF (11 digits) or CNPJ (14 digits), no punctuation. Personal data: never log. */
  document: string;
  email: string | null;
  phone: string | null;
}

export interface DeliveryAddress {
  street: string;
  number: string;
  complement: string | null;
  district: string;
  city: string;
  state: string;
  cep: string;
}

export interface OrderItem {
  sku: string;
  description: string;
  quantity: number;
  unitValueCents: number;
  weightGrams: number | null;
  lengthMm: number | null;
  widthMm: number | null;
  heightMm: number | null;
}

export interface OrderProps {
  id: string;
  source: string;
  externalReference: string;
  status: OrderStatus;
  recipient: Recipient;
  deliveryAddress: DeliveryAddress;
  items: OrderItem[];
  declaredValueCents: number;
  receivedAt: Date;
  updatedAt: Date;
  /** Optimistic concurrency token: the stored version this object was read at. */
  version: number;
}

export interface ReceiveOrderInput {
  id: string;
  source: string;
  externalReference: string;
  recipient: Recipient;
  deliveryAddress: DeliveryAddress;
  items: OrderItem[];
  declaredValueCents: number;
  now: Date;
}

const STATES = new Set(
  'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '),
);

/** The same limits as the HTTP contract (`ORDER_LIMITS` in `@tms/shared`). */
const MAX_CENTS = 2_147_483_647;
const MAX_QUANTITY = 10_000;
const MAX_WEIGHT_GRAMS = 1_000_000;
const MAX_SIDE_MM = 20_000;

function invalid(path: string, message: string): never {
  throw new ApplicationError('validation', message, {
    details: [{ path: `body.${path}`, message }],
  });
}

function isPositiveInt(value: number | null): value is number {
  return value !== null && Number.isInteger(value) && value > 0;
}

function validateItem(item: OrderItem, index: number): void {
  const at = (field: string) => `items.${index}.${field}`;
  if (!isPositiveInt(item.quantity) || item.quantity > MAX_QUANTITY) {
    invalid(at('quantity'), `Must be an integer from 1 to ${MAX_QUANTITY}`);
  }
  if (!isCents(item.unitValueCents)) {
    invalid(at('unitValueCents'), `Must be an integer of centavos from 0 to ${MAX_CENTS}`);
  }
  const measures = [item.weightGrams, item.lengthMm, item.widthMm, item.heightMm];
  const informed = measures.filter((value) => value !== null);
  if (informed.length > 0 && informed.length < measures.length) {
    invalid(at('weightGrams'), 'Weight and all dimensions must be informed together');
  }
  if (informed.some((value) => !isPositiveInt(value))) {
    invalid(at('weightGrams'), 'Weight and dimensions must be positive integers');
  }
  if (item.weightGrams !== null && item.weightGrams > MAX_WEIGHT_GRAMS) {
    invalid(at('weightGrams'), `Must be at most ${MAX_WEIGHT_GRAMS}`);
  }
  for (const field of ['lengthMm', 'widthMm', 'heightMm'] as const) {
    if ((item[field] ?? 0) > MAX_SIDE_MM) invalid(at(field), `Must be at most ${MAX_SIDE_MM}`);
  }
}

function isCents(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= MAX_CENTS;
}

function isMeasurable(item: OrderItem): boolean {
  // validateItem guarantees weight and dimensions come together.
  return item.weightGrams !== null;
}

/**
 * The demand that starts fulfillment. After creation an order only changes status: `cancel` and
 * `markShipped`. Editing recipient, address or items is not supported yet.
 */
export class Order {
  private constructor(private props: OrderProps) {}

  /** Receives an order and resolves it to `pending_data` or `ready_to_ship` in the same step. */
  static receive(input: ReceiveOrderInput): Order {
    if (input.items.length === 0) invalid('items', 'An order needs at least one item');
    input.items.forEach(validateItem);
    if (!isCents(input.declaredValueCents)) {
      invalid('declaredValueCents', `Must be an integer of centavos from 0 to ${MAX_CENTS}`);
    }
    const { cep, state } = input.deliveryAddress;
    if (!/^\d{8}$/.test(cep)) invalid('deliveryAddress.cep', 'Must be 8 digits');
    if (!STATES.has(state)) invalid('deliveryAddress.state', 'Must be a valid UF');

    const ready = input.items.every(isMeasurable);
    return new Order({
      id: input.id,
      source: input.source.trim(),
      externalReference: input.externalReference.trim(),
      status: ready ? 'ready_to_ship' : 'pending_data',
      recipient: { ...input.recipient },
      deliveryAddress: { ...input.deliveryAddress },
      items: input.items.map((item) => ({ ...item })),
      declaredValueCents: input.declaredValueCents,
      receivedAt: input.now,
      updatedAt: input.now,
      version: 1,
    });
  }

  /** Rebuilds an order from stored data. Stored values were validated when they were written. */
  static restore(props: OrderProps): Order {
    return new Order({
      ...props,
      recipient: { ...props.recipient },
      deliveryAddress: { ...props.deliveryAddress },
      items: props.items.map((item) => ({ ...item })),
    });
  }

  cancel(now: Date): void {
    if (this.props.status === 'shipped' || this.props.status === 'cancelled') {
      throw orderNotCancellable(this.props.status);
    }
    this.props = { ...this.props, status: 'cancelled', updatedAt: now };
  }

  /** Only a `ready_to_ship` order may get a shipment or be shipped. */
  assertReadyToShip(): void {
    if (this.props.status !== 'ready_to_ship') throw orderNotReadyToShip(this.props.status);
  }

  markShipped(now: Date): void {
    this.assertReadyToShip();
    this.props = { ...this.props, status: 'shipped', updatedAt: now };
  }

  get id(): string {
    return this.props.id;
  }
  get source(): string {
    return this.props.source;
  }
  get externalReference(): string {
    return this.props.externalReference;
  }
  get status(): OrderStatus {
    return this.props.status;
  }
  get declaredValueCents(): number {
    return this.props.declaredValueCents;
  }
  get receivedAt(): Date {
    return this.props.receivedAt;
  }
  get updatedAt(): Date {
    return this.props.updatedAt;
  }

  /** Called by the repository once the changes are stored. */
  markSaved(): void {
    this.props = { ...this.props, version: this.props.version + 1 };
  }

  snapshot(): OrderProps {
    return Order.restore(this.props).props;
  }
}
