export interface Session {
  /** SHA-256 of the token; the token itself is never stored. */
  tokenHash: string;
  userId: string;
  createdAt: Date;
  lastUsedAt: Date;
  /** The end regardless of use. */
  expiresAt: Date;
}

const HOUR_MS = 60 * 60 * 1000;
export const IDLE_LIMIT_MS = 8 * HOUR_MS;
export const ABSOLUTE_LIMIT_MS = 24 * HOUR_MS;

export function isLive(session: Session, now: Date): boolean {
  return now < session.expiresAt && now.getTime() - session.lastUsedAt.getTime() < IDLE_LIMIT_MS;
}
