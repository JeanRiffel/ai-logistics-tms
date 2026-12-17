import { describe, expect, it } from 'vitest';
import { createFreightApi } from './index.js';
import { Quotation } from './domain/quotation.js';
import { InMemoryQuotationRepository } from './testing/in-memory-quotation-repository.js';
import { failure, HOUR, offer, ORDER_ID, request, T0 } from './testing/quotation-fixtures.js';
import { CALLER } from '../../testing/callers.js';

const ID = '6f1c1d4e-0000-4000-8000-0000000000f1';

describe('FreightApi', () => {
  it('returns null for an unknown quotation', async () => {
    const api = createFreightApi({
      db: {} as never,
      repository: new InMemoryQuotationRepository(),
    });
    await expect(api.findQuotation(CALLER, ID)).resolves.toBeNull();
  });

  it('summarizes a quotation without a selection, then with the selected quote', async () => {
    const repository = new InMemoryQuotationRepository();
    const chosen = offer({ priceCents: 1800, leadTimeBusinessDays: 4 });
    const quotation = Quotation.request({
      id: ID,
      orderId: ORDER_ID,
      request,
      quotes: [failure(), chosen],
      now: T0,
    });
    await repository.add(quotation);
    const api = createFreightApi({ db: {} as never, repository, now: () => T0 });

    await expect(api.findQuotation(CALLER, ID)).resolves.toMatchObject({
      id: ID,
      orderId: ORDER_ID,
      status: 'quoted',
      request,
      selectedQuote: null,
    });

    quotation.select(chosen.id, T0);
    await repository.save(quotation);
    await expect(api.findQuotation(CALLER, ID)).resolves.toMatchObject({
      status: 'selected',
      selectedQuote: {
        quoteId: chosen.id,
        carrierId: chosen.carrierId,
        priceCents: 1800,
        leadTimeBusinessDays: 4,
        validUntil: chosen.validUntil,
      },
    });
  });

  it('reports an expired quotation as expired, without writing it', async () => {
    const repository = new InMemoryQuotationRepository();
    await repository.add(
      Quotation.request({ id: ID, orderId: ORDER_ID, request, quotes: [offer()], now: T0 }),
    );
    const api = createFreightApi({
      db: {} as never,
      repository,
      now: () => new Date(T0.getTime() + 25 * HOUR),
    });

    await expect(api.findQuotation(CALLER, ID)).resolves.toMatchObject({
      status: 'expired',
      selectedQuote: null,
    });
    expect((await repository.findById(ID))?.status).toBe('quoted');
  });
});
