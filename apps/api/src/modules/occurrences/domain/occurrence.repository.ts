import type {
  Occurrence,
  OccurrenceSeverity,
  OccurrenceStatus,
  OccurrenceType,
} from './occurrence.js';

export interface ListOccurrencesCriteria {
  shipmentId?: string | undefined;
  status?: OccurrenceStatus | undefined;
  type?: OccurrenceType | undefined;
  severity?: OccurrenceSeverity | undefined;
  assignee?: string | undefined;
  limit: number;
  offset: number;
}

export interface OccurrencePage {
  items: Occurrence[];
  total: number;
}

/** Occurrences by status and severity, over all occurrences; zero counts are absent. */
export type OccurrenceCounts = Partial<
  Record<OccurrenceStatus, Partial<Record<OccurrenceSeverity, number>>>
>;

/** Port implemented by the persistence adapter. */
export interface OccurrenceRepository {
  /**
   * Stores a new occurrence with its history. Rejects with `ConflictError`
   * (`OCCURRENCE_ALREADY_OPEN`) when the shipment already has an active one of the same type and cause.
   */
  add(occurrence: Occurrence): Promise<void>;
  /**
   * Persists the changed state and appends the history entries not stored yet, atomically.
   * Rejects with the same conflict when a reopened occurrence collides with an active one.
   * Rejects with `ConcurrentModificationError` when the occurrence changed since it was read.
   */
  save(occurrence: Occurrence): Promise<void>;
  /** The occurrence with its whole history, oldest entry first. */
  findById(id: string): Promise<Occurrence | null>;
  /** Newest first. */
  list(criteria: ListOccurrencesCriteria): Promise<OccurrencePage>;
  /** Counted in the database over every occurrence, not from a page. */
  summarize(): Promise<OccurrenceCounts>;
}
