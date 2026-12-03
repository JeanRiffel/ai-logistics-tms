import { ApplicationError } from '../../../shared/errors/application-error.js';
import type { Cnpj } from './cnpj.js';

export interface CarrierProps {
  id: string;
  legalName: string;
  tradeName: string | null;
  cnpj: Cnpj;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
  /** Optimistic concurrency token: the stored version this object was read at. */
  version: number;
}

export interface RegisterCarrierInput {
  id: string;
  legalName: string;
  tradeName?: string | undefined;
  cnpj: Cnpj;
  now: Date;
}

export interface UpdateCarrierInput {
  legalName?: string | undefined;
  /** `null` clears the trade name; `undefined` leaves it unchanged. */
  tradeName?: string | null | undefined;
  active?: boolean | undefined;
  now: Date;
}

function requireText(field: string, value: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > max) {
    throw new ApplicationError('validation', `${field} must have 1 to ${max} characters`, {
      details: [{ path: `body.${field}`, message: `Must have 1 to ${max} characters` }],
    });
  }
  return trimmed;
}

/**
 * A transportation company that can carry parcels. Carriers are never deleted: they are
 * deactivated, so shipments and quotes that reference them keep a valid target.
 *
 * Services, coverage and operating limits are deliberately not modeled yet; they arrive with
 * the first use case that needs them (freight quotation).
 */
export class Carrier {
  private constructor(private props: CarrierProps) {}

  static register(input: RegisterCarrierInput): Carrier {
    return new Carrier({
      id: input.id,
      legalName: requireText('legalName', input.legalName, 200),
      tradeName:
        input.tradeName === undefined ? null : requireText('tradeName', input.tradeName, 120),
      cnpj: input.cnpj,
      active: true,
      version: 1,
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  /** Rebuilds a carrier from stored data. Stored values were validated when they were written. */
  static restore(props: CarrierProps): Carrier {
    return new Carrier({ ...props });
  }

  /** The CNPJ identifies the company and never changes; register a new carrier instead. */
  update(input: UpdateCarrierInput): void {
    const next = { ...this.props };
    if (input.legalName !== undefined)
      next.legalName = requireText('legalName', input.legalName, 200);
    if (input.tradeName !== undefined) {
      next.tradeName =
        input.tradeName === null ? null : requireText('tradeName', input.tradeName, 120);
    }
    if (input.active !== undefined) next.active = input.active;

    const changed =
      next.legalName !== this.props.legalName ||
      next.tradeName !== this.props.tradeName ||
      next.active !== this.props.active;
    if (!changed) return;

    this.props = { ...next, updatedAt: input.now };
  }

  get id(): string {
    return this.props.id;
  }
  get legalName(): string {
    return this.props.legalName;
  }
  get tradeName(): string | null {
    return this.props.tradeName;
  }
  get cnpj(): Cnpj {
    return this.props.cnpj;
  }
  get active(): boolean {
    return this.props.active;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }
  get updatedAt(): Date {
    return this.props.updatedAt;
  }

  /** Called by the repository once the changes are stored. */
  markSaved(): void {
    this.props = { ...this.props, version: this.props.version + 1 };
  }

  snapshot(): CarrierProps {
    return { ...this.props };
  }
}
