import { and, asc, count, eq } from 'drizzle-orm';
import { ConcurrentModificationError } from '../../../../shared/errors/application-error.js';
import type { Database } from '../../../../shared/database/database.js';
import { duplicateCnpj } from '../../domain/carrier-errors.js';
import { Carrier } from '../../domain/carrier.js';
import type {
  CarrierPage,
  CarrierRepository,
  ListCarriersCriteria,
} from '../../domain/carrier.repository.js';
import type { Cnpj } from '../../domain/cnpj.js';
import { carriers } from './carriers.schema.js';

const UNIQUE_VIOLATION = '23505';

type CarrierRow = typeof carriers.$inferSelect;

function toDomain(row: CarrierRow): Carrier {
  return Carrier.restore({ ...row, cnpj: row.cnpj as Cnpj });
}

function toRow(carrier: Carrier): CarrierRow {
  return carrier.snapshot();
}

function isUniqueViolation(error: unknown): boolean {
  // postgres.js exposes the SQLSTATE as `code`; Drizzle may wrap it and keep it in `cause`.
  for (let current = error; current instanceof Error; current = current.cause) {
    if ((current as { code?: unknown }).code === UNIQUE_VIOLATION) return true;
  }
  return false;
}

export function createDrizzleCarrierRepository(db: Database): CarrierRepository {
  return {
    async add(carrier) {
      try {
        await db.insert(carriers).values(toRow(carrier));
      } catch (error) {
        if (isUniqueViolation(error)) throw duplicateCnpj();
        throw error;
      }
    },

    async save(carrier) {
      const { id, cnpj: _cnpj, createdAt: _createdAt, version, ...mutable } = toRow(carrier);
      const updated = await db
        .update(carriers)
        .set({ ...mutable, version: version + 1 })
        .where(and(eq(carriers.id, id), eq(carriers.version, version)))
        .returning({ id: carriers.id });
      if (updated.length === 0) throw new ConcurrentModificationError('carrier');
      carrier.markSaved();
    },

    async findById(id) {
      const [row] = await db.select().from(carriers).where(eq(carriers.id, id)).limit(1);
      return row ? toDomain(row) : null;
    },

    async findByCnpj(cnpj) {
      const [row] = await db.select().from(carriers).where(eq(carriers.cnpj, cnpj)).limit(1);
      return row ? toDomain(row) : null;
    },

    async list({ active, limit, offset }: ListCarriersCriteria): Promise<CarrierPage> {
      const where = active === undefined ? undefined : eq(carriers.active, active);
      const [rows, [totals]] = await Promise.all([
        db
          .select()
          .from(carriers)
          .where(where)
          .orderBy(asc(carriers.legalName), asc(carriers.id))
          .limit(limit)
          .offset(offset),
        db.select({ total: count() }).from(carriers).where(where),
      ]);
      return { items: rows.map(toDomain), total: totals?.total ?? 0 };
    },
  };
}
