/** A carrier's signing secret as stored: always encrypted. */
export interface StoredTrackingSecret {
  id: string;
  carrierId: string;
  sealed: string;
  createdAt: Date;
  /** `null` for the current secret; a rotated one stays valid until this instant. */
  expiresAt: Date | null;
}

export interface TrackingSecretRepository {
  /** The secrets still valid at `now`. */
  listValid(carrierId: string, now: Date): Promise<StoredTrackingSecret[]>;
  /**
   * Makes `secret` the current one. The previous current secret expires at `previousExpiresAt`,
   * and any older one is removed, so a carrier holds two at most. Atomic.
   */
  rotate(secret: StoredTrackingSecret, previousExpiresAt: Date): Promise<void>;
}
