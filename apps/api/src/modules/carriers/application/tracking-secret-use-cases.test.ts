import { beforeEach, describe, expect, it } from 'vitest';
import { NotFoundError } from '../../../shared/errors/application-error.js';
import { createSecretCrypto, hmacHex } from '../infrastructure/secret-crypto.js';
import { InMemoryTrackingSecretRepository } from '../testing/in-memory-tracking-secret-repository.js';
import {
  makeIssueTrackingSecret,
  makeVerifyTrackingSignature,
  ROTATION_WINDOW_MS,
  type TrackingSecretDeps,
} from './tracking-secret-use-cases.js';
import { CALLER } from '../../../testing/callers.js';

const CARRIER = '6f1c1d4e-0000-4000-8000-0000000000c1';
const OTHER = '6f1c1d4e-0000-4000-8000-0000000000c2';
const T0 = new Date('2026-12-16T12:00:00.000Z');

describe('tracking secrets', () => {
  let now: Date;
  let secrets: InMemoryTrackingSecretRepository;
  let deps: TrackingSecretDeps;

  beforeEach(() => {
    now = T0;
    secrets = new InMemoryTrackingSecretRepository();
    let n = 0;
    deps = {
      carriers: {
        findById: (id) => Promise.resolve(id === CARRIER ? ({} as never) : null),
      },
      secrets,
      crypto: createSecretCrypto('ab'.repeat(32)),
      newId: () => `6f1c1d4e-0000-4000-8000-${String(++n).padStart(12, '0')}`,
      now: () => now,
    };
  });

  const signedWith = (secret: string, carrierId = CARRIER) =>
    makeVerifyTrackingSignature(deps)(carrierId, 'message', hmacHex(secret, 'message'));

  it('issues a 256-bit secret that verifies, and stores it encrypted', async () => {
    const secret = await makeIssueTrackingSecret(deps)(CALLER, CARRIER);

    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    const [stored] = await secrets.listValid(CARRIER, now);
    expect(stored?.sealed).not.toContain(secret);
    expect(await signedWith(secret)).toBe(true);
    expect(await signedWith('cd'.repeat(32))).toBe(false);
  });

  it('keeps the previous secret for the rotation window only, and drops older ones', async () => {
    const issue = makeIssueTrackingSecret(deps);
    const first = await issue(CALLER, CARRIER);
    const second = await issue(CALLER, CARRIER);
    expect([await signedWith(first), await signedWith(second)]).toEqual([true, true]);

    const third = await issue(CALLER, CARRIER);
    expect(await signedWith(first)).toBe(false);

    now = new Date(T0.getTime() + ROTATION_WINDOW_MS);
    expect([await signedWith(second), await signedWith(third)]).toEqual([false, true]);
  });

  it('does not verify for a carrier without a secret, or with another carrier’s', async () => {
    const secret = await makeIssueTrackingSecret(deps)(CALLER, CARRIER);

    expect(await signedWith(secret, OTHER)).toBe(false);
  });

  it('refuses to issue for an unknown carrier', async () => {
    await expect(makeIssueTrackingSecret(deps)(CALLER, OTHER)).rejects.toThrow(NotFoundError);
  });

  it('cannot open a secret sealed with another key', () => {
    const sealed = createSecretCrypto('ab'.repeat(32)).seal('secret');

    expect(() => createSecretCrypto('cd'.repeat(32)).open(sealed)).toThrow();
  });
});
