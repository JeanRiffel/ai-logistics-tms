import type { Quotation, QuotationStatus } from './quotation.js';

export interface ListQuotationsCriteria {
  orderId?: string | undefined;
  status?: QuotationStatus | undefined;
  limit: number;
  offset: number;
}

export interface QuotationPage {
  items: Quotation[];
  total: number;
}

/** Port implemented by the persistence adapter. */
export interface QuotationRepository {
  add(quotation: Quotation): Promise<void>;
  /**
   * Persists status, selected quote and `updatedAt`; the request and quotes never change.
   * Rejects with `ConcurrentModificationError` when the quotation changed since it was read.
   */
  save(quotation: Quotation): Promise<void>;
  findById(id: string): Promise<Quotation | null>;
  /**
   * The `quoted` and `expired` filters (and `total`) follow quote validity at `at`, whether or not
   * the expiry was stored. Items are returned as stored.
   */
  list(criteria: ListQuotationsCriteria, at: Date): Promise<QuotationPage>;
}
