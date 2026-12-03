import { and, count, desc, eq } from 'drizzle-orm';
import { ConcurrentModificationError } from '../../../../shared/errors/application-error.js';
import type { Database } from '../../../../shared/database/database.js';
import { Quotation, type Quote } from '../../domain/quotation.js';
import type {
  ListQuotationsCriteria,
  QuotationPage,
  QuotationRepository,
} from '../../domain/quotation.repository.js';
import { quotations, type StoredQuote } from './freight.schema.js';

type QuotationRow = typeof quotations.$inferSelect;

function toStoredQuote(quote: Quote): StoredQuote {
  return { ...quote, validUntil: quote.validUntil?.toISOString() ?? null };
}

function toQuote(stored: StoredQuote): Quote {
  return { ...stored, validUntil: stored.validUntil ? new Date(stored.validUntil) : null };
}

function toDomain(row: QuotationRow): Quotation {
  return Quotation.restore({ ...row, quotes: row.quotes.map(toQuote) });
}

export function createDrizzleQuotationRepository(db: Database): QuotationRepository {
  return {
    async add(quotation) {
      const props = quotation.snapshot();
      await db.insert(quotations).values({ ...props, quotes: props.quotes.map(toStoredQuote) });
    },

    async save(quotation) {
      const { id, status, selectedQuoteId, updatedAt, version } = quotation.snapshot();
      const updated = await db
        .update(quotations)
        .set({ status, selectedQuoteId, updatedAt, version: version + 1 })
        .where(and(eq(quotations.id, id), eq(quotations.version, version)))
        .returning({ id: quotations.id });
      if (updated.length === 0) throw new ConcurrentModificationError('quotation');
      quotation.markSaved();
    },

    async findById(id) {
      const [row] = await db.select().from(quotations).where(eq(quotations.id, id)).limit(1);
      return row ? toDomain(row) : null;
    },

    async list({ orderId, status, limit, offset }: ListQuotationsCriteria): Promise<QuotationPage> {
      const where = and(
        orderId === undefined ? undefined : eq(quotations.orderId, orderId),
        status === undefined ? undefined : eq(quotations.status, status),
      );
      const [rows, [totals]] = await Promise.all([
        db
          .select()
          .from(quotations)
          .where(where)
          .orderBy(desc(quotations.createdAt), quotations.id)
          .limit(limit)
          .offset(offset),
        db.select({ total: count() }).from(quotations).where(where),
      ]);
      return { items: rows.map(toDomain), total: totals?.total ?? 0 };
    },
  };
}
