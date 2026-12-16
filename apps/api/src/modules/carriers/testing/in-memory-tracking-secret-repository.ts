import type {
  StoredTrackingSecret,
  TrackingSecretRepository,
} from '../domain/tracking-secret.repository.js';

/** Test double with the same observable behavior as the PostgreSQL adapter. */
export class InMemoryTrackingSecretRepository implements TrackingSecretRepository {
  private rows: StoredTrackingSecret[] = [];

  listValid(carrierId: string, now: Date): Promise<StoredTrackingSecret[]> {
    return Promise.resolve(
      this.rows.filter(
        (row) => row.carrierId === carrierId && (row.expiresAt === null || row.expiresAt > now),
      ),
    );
  }

  rotate(secret: StoredTrackingSecret, previousExpiresAt: Date): Promise<void> {
    this.rows = this.rows
      .filter((row) => row.carrierId !== secret.carrierId || row.expiresAt === null)
      .map((row) =>
        row.carrierId === secret.carrierId ? { ...row, expiresAt: previousExpiresAt } : row,
      );
    this.rows.push({ ...secret });
    return Promise.resolve();
  }
}
