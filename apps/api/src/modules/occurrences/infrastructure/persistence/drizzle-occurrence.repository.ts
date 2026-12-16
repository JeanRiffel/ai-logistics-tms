import { and, asc, count, desc, eq, inArray } from 'drizzle-orm';
import { ConcurrentModificationError } from '../../../../shared/errors/application-error.js';
import type { Database } from '../../../../shared/database/database.js';
import { occurrenceAlreadyOpen } from '../../domain/occurrence-errors.js';
import { Occurrence } from '../../domain/occurrence.js';
import type {
  ListOccurrencesCriteria,
  OccurrenceCounts,
  OccurrencePage,
  OccurrenceRepository,
} from '../../domain/occurrence.repository.js';
import { occurrenceActions, occurrences } from './occurrences.schema.js';

const UNIQUE_VIOLATION = '23505';

function isUniqueViolation(error: unknown): boolean {
  // postgres.js exposes the SQLSTATE as `code`; Drizzle may wrap it and keep it in `cause`.
  for (let current = error; current instanceof Error; current = current.cause) {
    if ((current as { code?: unknown }).code === UNIQUE_VIOLATION) return true;
  }
  return false;
}

type Row = typeof occurrences.$inferSelect;
type ActionRow = typeof occurrenceActions.$inferSelect;

function toDomain(row: Row, actions: ActionRow[]): Occurrence {
  return Occurrence.restore({
    ...row,
    actions: actions.map(({ occurrenceId: _occurrenceId, ...action }) => action),
  });
}

export function createDrizzleOccurrenceRepository(db: Database): OccurrenceRepository {
  async function withActions(rows: Row[]): Promise<Occurrence[]> {
    if (rows.length === 0) return [];
    const actions = await db
      .select()
      .from(occurrenceActions)
      .where(
        inArray(
          occurrenceActions.occurrenceId,
          rows.map((row) => row.id),
        ),
      )
      .orderBy(asc(occurrenceActions.createdAt), asc(occurrenceActions.id));
    return rows.map((row) =>
      toDomain(
        row,
        actions.filter((a) => a.occurrenceId === row.id),
      ),
    );
  }

  /** Writes the row and every history entry (existing ones are skipped) in one transaction. */
  async function persist(occurrence: Occurrence, mode: 'insert' | 'update'): Promise<void> {
    const { actions, ...row } = occurrence.snapshot();
    try {
      await db.transaction(async (tx) => {
        if (mode === 'insert') await tx.insert(occurrences).values(row);
        else {
          const updated = await tx
            .update(occurrences)
            .set({ ...row, version: row.version + 1 })
            .where(and(eq(occurrences.id, row.id), eq(occurrences.version, row.version)))
            .returning({ id: occurrences.id });
          // Throwing rolls back, so the history never records a step that was not applied.
          if (updated.length === 0) throw new ConcurrentModificationError('occurrence');
        }
        await tx
          .insert(occurrenceActions)
          .values(actions.map((action) => ({ ...action, occurrenceId: row.id })))
          .onConflictDoNothing();
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw occurrenceAlreadyOpen();
      throw error;
    }
  }

  return {
    add: (occurrence) => persist(occurrence, 'insert'),
    async save(occurrence) {
      await persist(occurrence, 'update');
      occurrence.markSaved();
    },

    async findById(id) {
      const [row] = await db.select().from(occurrences).where(eq(occurrences.id, id)).limit(1);
      return row ? ((await withActions([row]))[0] ?? null) : null;
    },

    async list({
      shipmentId,
      status,
      type,
      severity,
      assignee,
      limit,
      offset,
    }: ListOccurrencesCriteria): Promise<OccurrencePage> {
      const where = and(
        shipmentId === undefined ? undefined : eq(occurrences.shipmentId, shipmentId),
        status === undefined ? undefined : eq(occurrences.status, status),
        type === undefined ? undefined : eq(occurrences.type, type),
        severity === undefined ? undefined : eq(occurrences.severity, severity),
        assignee === undefined ? undefined : eq(occurrences.assignee, assignee),
      );
      const [rows, [totals]] = await Promise.all([
        db
          .select()
          .from(occurrences)
          .where(where)
          .orderBy(desc(occurrences.createdAt), occurrences.id)
          .limit(limit)
          .offset(offset),
        db.select({ total: count() }).from(occurrences).where(where),
      ]);
      return { items: await withActions(rows), total: totals?.total ?? 0 };
    },

    async summarize(): Promise<OccurrenceCounts> {
      const rows = await db
        .select({ status: occurrences.status, severity: occurrences.severity, total: count() })
        .from(occurrences)
        .groupBy(occurrences.status, occurrences.severity);
      const counts: OccurrenceCounts = {};
      for (const { status, severity, total } of rows) (counts[status] ??= {})[severity] = total;
      return counts;
    },
  };
}
