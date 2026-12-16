import { and, eq, gt, isNotNull, isNull, or } from 'drizzle-orm';
import type { Database } from '../../../../shared/database/database.js';
import type {
  StoredTrackingSecret,
  TrackingSecretRepository,
} from '../../domain/tracking-secret.repository.js';
import { trackingSecrets } from './carriers.schema.js';

export function createDrizzleTrackingSecretRepository(db: Database): TrackingSecretRepository {
  return {
    async listValid(carrierId, now) {
      const rows = await db
        .select()
        .from(trackingSecrets)
        .where(
          and(
            eq(trackingSecrets.carrierId, carrierId),
            or(isNull(trackingSecrets.expiresAt), gt(trackingSecrets.expiresAt, now)),
          ),
        );
      return rows.map(({ id, sealed, createdAt, expiresAt }): StoredTrackingSecret => ({
        id,
        carrierId,
        sealed,
        createdAt,
        expiresAt,
      }));
    },

    async rotate(secret, previousExpiresAt) {
      await db.transaction(async (tx) => {
        const ofCarrier = eq(trackingSecrets.carrierId, secret.carrierId);
        await tx
          .delete(trackingSecrets)
          .where(and(ofCarrier, isNotNull(trackingSecrets.expiresAt)));
        await tx
          .update(trackingSecrets)
          .set({ expiresAt: previousExpiresAt })
          .where(and(ofCarrier, isNull(trackingSecrets.expiresAt)));
        await tx.insert(trackingSecrets).values(secret);
      });
    },
  };
}
