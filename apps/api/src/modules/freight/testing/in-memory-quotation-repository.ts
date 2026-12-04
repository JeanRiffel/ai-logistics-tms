import { ConcurrentModificationError } from '../../../shared/errors/application-error.js';
import { Quotation } from '../domain/quotation.js';
import type {
  ListQuotationsCriteria,
  QuotationPage,
  QuotationRepository,
} from '../domain/quotation.repository.js';

/** Test double with the same observable behavior as the PostgreSQL adapter. */
export class InMemoryQuotationRepository implements QuotationRepository {
  private readonly rows = new Map<string, Quotation>();

  add(quotation: Quotation): Promise<void> {
    this.rows.set(quotation.id, Quotation.restore(quotation.snapshot()));
    return Promise.resolve();
  }

  save(quotation: Quotation): Promise<void> {
    if (this.rows.get(quotation.id)?.snapshot().version !== quotation.snapshot().version) {
      return Promise.reject(new ConcurrentModificationError('quotation'));
    }
    quotation.markSaved();
    this.rows.set(quotation.id, Quotation.restore(quotation.snapshot()));
    return Promise.resolve();
  }

  findById(id: string): Promise<Quotation | null> {
    const row = this.rows.get(id);
    return Promise.resolve(row ? Quotation.restore(row.snapshot()) : null);
  }

  list(
    { orderId, status, limit, offset }: ListQuotationsCriteria,
    at: Date,
  ): Promise<QuotationPage> {
    const statusAt = (quotation: Quotation) => {
      const copy = Quotation.restore(quotation.snapshot());
      copy.expireIfDue(at);
      return copy.status;
    };
    const matching = [...this.rows.values()]
      .filter((q) => orderId === undefined || q.orderId === orderId)
      .filter((q) => status === undefined || statusAt(q) === status)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id));
    return Promise.resolve({
      items: matching.slice(offset, offset + limit).map((q) => Quotation.restore(q.snapshot())),
      total: matching.length,
    });
  }
}
