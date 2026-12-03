import type { Carrier } from './carrier.js';
import type { Cnpj } from './cnpj.js';

export interface ListCarriersCriteria {
  active?: boolean | undefined;
  limit: number;
  offset: number;
}

export interface CarrierPage {
  items: Carrier[];
  total: number;
}

/** Port implemented by the persistence adapter. */
export interface CarrierRepository {
  /** Rejects with `ConflictError` (`CARRIER_CNPJ_ALREADY_REGISTERED`) when the CNPJ exists. */
  add(carrier: Carrier): Promise<void>;
  /** Rejects with `ConcurrentModificationError` when the carrier changed since it was read. */
  save(carrier: Carrier): Promise<void>;
  findById(id: string): Promise<Carrier | null>;
  findByCnpj(cnpj: Cnpj): Promise<Carrier | null>;
  list(criteria: ListCarriersCriteria): Promise<CarrierPage>;
}
