import { describe, it } from 'vitest';
import { expectPermission, type Operations } from '../../../testing/expect-permission.js';
import { createFreightApi } from '../index.js';
import { createMockQuoteProvider } from '../infrastructure/providers/mock-quote-provider.js';
import { InMemoryQuotationRepository } from '../testing/in-memory-quotation-repository.js';
import { makeQuotationUseCases } from './quotation-use-cases.js';

describe('freight authorization', () => {
  const quotations = new InMemoryQuotationRepository();
  const useCases = makeQuotationUseCases({
    quotations,
    orders: { findOrder: () => Promise.resolve(null) },
    carriers: { listActiveCarriers: () => Promise.resolve([]) },
    provider: createMockQuoteProvider(),
    providerTimeoutMs: 10,
    newId: () => 'id',
    now: () => new Date(),
  });
  const api = createFreightApi({ db: {} as never, repository: quotations });

  it.each([
    ['requestQuotation', 'freight:write', (c) => useCases.requestQuotation(c, { orderId: 'x' })],
    ['getQuotation', 'freight:read', (c) => useCases.getQuotation(c, 'x')],
    ['listQuotations', 'freight:read', (c) => useCases.listQuotations(c, { limit: 1, offset: 0 })],
    [
      'selectQuote',
      'freight:write',
      (c) => useCases.selectQuote(c, { quotationId: 'x', quoteId: 'y' }),
    ],
    ['findQuotation', 'freight:read', (c) => api.findQuotation(c, 'x')],
  ] satisfies Operations)('%s takes %s', (_name, permission, operation) =>
    expectPermission(permission, operation),
  );
});
