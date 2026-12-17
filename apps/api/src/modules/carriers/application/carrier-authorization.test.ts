import { describe, it } from 'vitest';
import { expectPermission, type Operations } from '../../../testing/expect-permission.js';
import { createSecretCrypto } from '../infrastructure/secret-crypto.js';
import { createCarriersApi } from '../index.js';
import { InMemoryCarrierRepository } from '../testing/in-memory-carrier-repository.js';
import { InMemoryTrackingSecretRepository } from '../testing/in-memory-tracking-secret-repository.js';
import { makeCarrierUseCases } from './carrier-use-cases.js';
import { makeIssueTrackingSecret } from './tracking-secret-use-cases.js';

describe('carriers authorization', () => {
  const carriers = new InMemoryCarrierRepository();
  const deps = { carriers, newId: () => 'id', now: () => new Date() };
  const useCases = makeCarrierUseCases(deps);
  const api = createCarriersApi({
    db: {} as never,
    repository: carriers,
    trackingSecretKey: '11'.repeat(32),
    secretRepository: new InMemoryTrackingSecretRepository(),
  });
  const issue = makeIssueTrackingSecret({
    ...deps,
    secrets: new InMemoryTrackingSecretRepository(),
    crypto: createSecretCrypto('11'.repeat(32)),
  });

  it.each([
    [
      'registerCarrier',
      'carriers:write',
      (c) => useCases.registerCarrier(c, { legalName: 'Rapido', cnpj: '11222333000181' }),
    ],
    ['updateCarrier', 'carriers:write', (c) => useCases.updateCarrier(c, { id: 'x' })],
    ['getCarrier', 'carriers:read', (c) => useCases.getCarrier(c, 'x')],
    ['listCarriers', 'carriers:read', (c) => useCases.listCarriers(c, { limit: 1, offset: 0 })],
    ['issueTrackingSecret', 'carriers:write', (c) => issue(c, 'x')],
    ['findCarrier', 'carriers:read', (c) => api.findCarrier(c, 'x')],
    ['listActiveCarriers', 'carriers:read', (c) => api.listActiveCarriers(c)],
  ] satisfies Operations)('%s takes %s', (_name, permission, operation) =>
    expectPermission(permission, operation),
  );
});
