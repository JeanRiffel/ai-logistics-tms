import type { CallerContext } from '../../../shared/application/caller-context.js';
import { requirePermission } from '../../../shared/application/authorization.js';
import { NotFoundError } from '../../../shared/errors/application-error.js';
import type { CarrierRepository } from '../domain/carrier.repository.js';
import type { TrackingSecretRepository } from '../domain/tracking-secret.repository.js';

/** Cryptography behind a port: random secrets, encryption at rest and HMAC comparison. */
export interface SecretCrypto {
  generate(): string;
  seal(secret: string): string;
  open(sealed: string): string;
  /** Constant-time comparison of the expected HMAC of `message` with `signature` (hex). */
  matches(secret: string, message: string, signature: string): boolean;
}

/** How long a replaced secret still works, so the carrier can switch without losing events. */
export const ROTATION_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface TrackingSecretDeps {
  carriers: Pick<CarrierRepository, 'findById'>;
  secrets: TrackingSecretRepository;
  crypto: SecretCrypto;
  newId: () => string;
  now: () => Date;
}

/** Creates the carrier's secret, or rotates it. The plain text is returned only here. */
export function makeIssueTrackingSecret({
  carriers,
  secrets,
  crypto,
  newId,
  now,
}: TrackingSecretDeps) {
  return async (caller: CallerContext, carrierId: string): Promise<string> => {
    requirePermission(caller, 'carriers:write');
    if (!(await carriers.findById(carrierId))) throw new NotFoundError('Carrier', carrierId);
    const secret = crypto.generate();
    const at = now();
    await secrets.rotate(
      { id: newId(), carrierId, sealed: crypto.seal(secret), createdAt: at, expiresAt: null },
      new Date(at.getTime() + ROTATION_WINDOW_MS),
    );
    return secret;
  };
}

/**
 * Whether `signature` signs `message` with a valid secret of the carrier. An unknown carrier and
 * one without a secret are compared against a throwaway secret, to take as long as a wrong one.
 */
export function makeVerifyTrackingSignature({ secrets, crypto, now }: TrackingSecretDeps) {
  const decoy = crypto.generate();
  return async (carrierId: string, message: string, signature: string): Promise<boolean> => {
    const stored = await secrets.listValid(carrierId, now());
    if (stored.length === 0) {
      crypto.matches(decoy, message, signature);
      return false;
    }
    return stored
      .map((s) => crypto.matches(crypto.open(s.sealed), message, signature))
      .some(Boolean);
  };
}
