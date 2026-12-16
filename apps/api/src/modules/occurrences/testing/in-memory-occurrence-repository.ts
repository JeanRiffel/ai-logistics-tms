import { ConcurrentModificationError } from '../../../shared/errors/application-error.js';
import { occurrenceAlreadyOpen } from '../domain/occurrence-errors.js';
import { isActive, Occurrence } from '../domain/occurrence.js';
import type {
  ListOccurrencesCriteria,
  OccurrenceCounts,
  OccurrencePage,
  OccurrenceRepository,
} from '../domain/occurrence.repository.js';

const copy = (occurrence: Occurrence) => Occurrence.restore(occurrence.snapshot());

/** Test double with the same observable behavior as the PostgreSQL adapter. */
export class InMemoryOccurrenceRepository implements OccurrenceRepository {
  private readonly rows = new Map<string, Occurrence>();

  private collides(occurrence: Occurrence): boolean {
    return (
      isActive(occurrence.status) &&
      [...this.rows.values()].some(
        (row) =>
          row.id !== occurrence.id &&
          isActive(row.status) &&
          row.shipmentId === occurrence.shipmentId &&
          row.type === occurrence.type &&
          row.cause === occurrence.cause,
      )
    );
  }

  add(occurrence: Occurrence): Promise<void> {
    if (this.collides(occurrence)) return Promise.reject(occurrenceAlreadyOpen());
    this.rows.set(occurrence.id, copy(occurrence));
    return Promise.resolve();
  }

  save(occurrence: Occurrence): Promise<void> {
    if (this.rows.get(occurrence.id)?.snapshot().version !== occurrence.snapshot().version) {
      return Promise.reject(new ConcurrentModificationError('occurrence'));
    }
    if (this.collides(occurrence)) return Promise.reject(occurrenceAlreadyOpen());
    occurrence.markSaved();
    this.rows.set(occurrence.id, copy(occurrence));
    return Promise.resolve();
  }

  findById(id: string): Promise<Occurrence | null> {
    const row = this.rows.get(id);
    return Promise.resolve(row ? copy(row) : null);
  }

  list({
    shipmentId,
    status,
    type,
    severity,
    assignee,
    limit,
    offset,
  }: ListOccurrencesCriteria): Promise<OccurrencePage> {
    const matching = [...this.rows.values()]
      .filter((o) => shipmentId === undefined || o.shipmentId === shipmentId)
      .filter((o) => status === undefined || o.status === status)
      .filter((o) => type === undefined || o.type === type)
      .filter((o) => severity === undefined || o.snapshot().severity === severity)
      .filter((o) => assignee === undefined || o.snapshot().assignee === assignee)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id));
    return Promise.resolve({
      items: matching.slice(offset, offset + limit).map(copy),
      total: matching.length,
    });
  }

  summarize(): Promise<OccurrenceCounts> {
    const counts: OccurrenceCounts = {};
    for (const occurrence of this.rows.values()) {
      const { status, severity } = occurrence.snapshot();
      const bySeverity = (counts[status] ??= {});
      bySeverity[severity] = (bySeverity[severity] ?? 0) + 1;
    }
    return Promise.resolve(counts);
  }
}
