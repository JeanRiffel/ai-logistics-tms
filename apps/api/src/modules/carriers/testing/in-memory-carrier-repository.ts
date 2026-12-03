import { ConcurrentModificationError } from '../../../shared/errors/application-error.js';
import { duplicateCnpj } from '../domain/carrier-errors.js';
import { Carrier } from '../domain/carrier.js';
import type {
  CarrierPage,
  CarrierRepository,
  ListCarriersCriteria,
} from '../domain/carrier.repository.js';
import type { Cnpj } from '../domain/cnpj.js';

/** Test double with the same observable behavior as the PostgreSQL adapter. */
export class InMemoryCarrierRepository implements CarrierRepository {
  private readonly rows = new Map<string, Carrier>();

  add(carrier: Carrier): Promise<void> {
    if ([...this.rows.values()].some((row) => row.cnpj === carrier.cnpj)) {
      return Promise.reject(duplicateCnpj());
    }
    this.rows.set(carrier.id, Carrier.restore(carrier.snapshot()));
    return Promise.resolve();
  }

  save(carrier: Carrier): Promise<void> {
    if (this.rows.get(carrier.id)?.snapshot().version !== carrier.snapshot().version) {
      return Promise.reject(new ConcurrentModificationError('carrier'));
    }
    carrier.markSaved();
    this.rows.set(carrier.id, Carrier.restore(carrier.snapshot()));
    return Promise.resolve();
  }

  findById(id: string): Promise<Carrier | null> {
    const row = this.rows.get(id);
    return Promise.resolve(row ? Carrier.restore(row.snapshot()) : null);
  }

  findByCnpj(cnpj: Cnpj): Promise<Carrier | null> {
    const row = [...this.rows.values()].find((candidate) => candidate.cnpj === cnpj);
    return Promise.resolve(row ? Carrier.restore(row.snapshot()) : null);
  }

  list({ active, limit, offset }: ListCarriersCriteria): Promise<CarrierPage> {
    const matching = [...this.rows.values()]
      .filter((carrier) => active === undefined || carrier.active === active)
      .sort((a, b) => a.legalName.localeCompare(b.legalName) || a.id.localeCompare(b.id));
    return Promise.resolve({
      items: matching.slice(offset, offset + limit).map((c) => Carrier.restore(c.snapshot())),
      total: matching.length,
    });
  }
}
