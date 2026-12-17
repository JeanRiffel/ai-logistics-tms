import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrderSummary } from '../../orders/index.js';
import type { Quotation } from '../domain/quotation.js';
import type { CarrierQuoteProvider } from '../domain/quote-provider.js';
import { QuoteProviderError } from '../domain/quote-provider.js';
import { createMockQuoteProvider } from '../infrastructure/providers/mock-quote-provider.js';
import { InMemoryQuotationRepository } from '../testing/in-memory-quotation-repository.js';
import { CARRIER_A, CARRIER_B, HOUR, ORDER_ID, T0 } from '../testing/quotation-fixtures.js';
import { makeQuotationUseCases } from './quotation-use-cases.js';
import { CALLER } from '../../../testing/callers.js';

const item = {
  sku: 'S',
  description: 'Item',
  quantity: 2,
  unitValueCents: 5000,
  weightGrams: 300,
  lengthMm: 200,
  widthMm: 100,
  heightMm: 50,
};

function order(overrides: Partial<OrderSummary> = {}): OrderSummary {
  return {
    id: ORDER_ID,
    status: 'ready_to_ship',
    recipient: { name: 'M', document: '12345678901', email: null, phone: null },
    deliveryAddress: {
      street: 'R',
      number: '1',
      complement: null,
      district: 'D',
      city: 'C',
      state: 'SP',
      cep: '01310100',
    },
    items: [item, { ...item, quantity: 1, lengthMm: 300, widthMm: 80, heightMm: 20 }],
    declaredValueCents: 10000,
    ...overrides,
  };
}

describe('quotation use cases', () => {
  let repository: InMemoryQuotationRepository;
  let current: OrderSummary | null;
  let carrierIds: string[];
  let provider: CarrierQuoteProvider;
  let clock: Date;
  let seq: number;

  const build = (timeoutMs = 1000) =>
    makeQuotationUseCases({
      quotations: repository,
      orders: { findOrder: () => Promise.resolve(current) },
      carriers: {
        listActiveCarriers: () =>
          Promise.resolve(
            carrierIds.map((id) => ({
              id,
              legalName: id,
              tradeName: null,
              cnpj: '',
              active: true,
            })),
          ),
      },
      provider,
      providerTimeoutMs: timeoutMs,
      newId: () => `6f1c1d4e-0000-4000-8000-${String(++seq).padStart(12, '0')}`,
      now: () => clock,
    });

  beforeEach(() => {
    repository = new InMemoryQuotationRepository();
    current = order();
    carrierIds = [CARRIER_A, CARRIER_B];
    provider = createMockQuoteProvider();
    clock = T0;
    seq = 0;
  });

  it('quotes every active carrier service and snapshots the parcel', async () => {
    const quotation = await build().requestQuotation(CALLER, { orderId: ORDER_ID });

    expect(quotation.status).toBe('quoted');
    expect(quotation.snapshot().quotes).toHaveLength(4);
    // weight 2*300+300; largest footprint 300x100; height stacked 2*50+20
    expect(quotation.request).toEqual({
      destinationCep: '01310100',
      weightGrams: 900,
      lengthMm: 300,
      widthMm: 100,
      heightMm: 120,
      declaredValueCents: 10000,
    });
  });

  it('refuses unknown and non ready_to_ship orders', async () => {
    current = null;
    await expect(build().requestQuotation(CALLER, { orderId: ORDER_ID })).rejects.toMatchObject({
      kind: 'not_found',
    });
    current = order({ status: 'pending_data' });
    await expect(build().requestQuotation(CALLER, { orderId: ORDER_ID })).rejects.toMatchObject({
      code: 'ORDER_NOT_QUOTABLE',
    });
  });

  it('records failed quotes when a provider fails, without failing the others', async () => {
    provider = {
      quote: (input, signal) =>
        input.carrierId === CARRIER_A
          ? Promise.reject(new QuoteProviderError('CARRIER_UNAVAILABLE', 'down'))
          : createMockQuoteProvider().quote(input, signal),
    };
    const quotation = await build().requestQuotation(CALLER, { orderId: ORDER_ID });
    const quotes = quotation.snapshot().quotes;

    expect(quotation.status).toBe('quoted');
    expect(quotes.filter((q) => q.carrierId === CARRIER_A)).toEqual([
      expect.objectContaining({
        serviceCode: 'all',
        failure: { code: 'CARRIER_UNAVAILABLE', message: 'down' },
      }),
    ]);
    expect(quotes.filter((q) => q.carrierId === CARRIER_B && q.failure === null)).toHaveLength(2);
  });

  it('hides unexpected provider errors behind a generic failure', async () => {
    provider = { quote: () => Promise.reject(new Error('secret internals')) };
    const quotation = await build().requestQuotation(CALLER, { orderId: ORDER_ID });

    expect(quotation.status).toBe('no_quote');
    expect(JSON.stringify(quotation.snapshot().quotes)).not.toContain('secret');
    expect(quotation.snapshot().quotes[0]?.failure?.code).toBe('PROVIDER_ERROR');
  });

  it('records a timeout when a carrier does not answer in time', async () => {
    provider = { quote: () => new Promise(() => undefined) };
    const quotation = await build(20).requestQuotation(CALLER, { orderId: ORDER_ID });

    expect(quotation.status).toBe('no_quote');
    expect(quotation.snapshot().quotes.map((q) => q.failure?.code)).toEqual([
      'PROVIDER_TIMEOUT',
      'PROVIDER_TIMEOUT',
    ]);
  });

  it('is no_quote when there are no active carriers or no coverage', async () => {
    carrierIds = [];
    expect((await build().requestQuotation(CALLER, { orderId: ORDER_ID })).status).toBe('no_quote');

    carrierIds = [CARRIER_A];
    current = order({ deliveryAddress: { ...order().deliveryAddress, cep: '99000000' } });
    expect((await build().requestQuotation(CALLER, { orderId: ORDER_ID })).status).toBe('no_quote');
  });

  it('selects a quote, once', async () => {
    const useCases = build();
    const quotation = await useCases.requestQuotation(CALLER, { orderId: ORDER_ID });
    const quoteId = quotation.ranked('cheapest')[0]!.quote.id;

    const selected = await useCases.selectQuote(CALLER, { quotationId: quotation.id, quoteId });
    expect(selected.selectedQuoteId).toBe(quoteId);
    expect((await useCases.getQuotation(CALLER, quotation.id)).status).toBe('selected');
    await expect(
      useCases.selectQuote(CALLER, { quotationId: quotation.id, quoteId }),
    ).rejects.toMatchObject({ code: 'QUOTATION_ALREADY_SELECTED' });
  });

  async function requestAndPick() {
    const useCases = build();
    const quotation = await useCases.requestQuotation(CALLER, { orderId: ORDER_ID });
    const quoteId = quotation.ranked('cheapest')[0]!.quote.id;
    return { useCases, id: quotation.id, quoteId };
  }

  const expiresAt = new Date(T0.getTime() + 24 * HOUR);
  const afterExpiry = new Date(T0.getTime() + 25 * HOUR);

  it('reports an expired quotation on read without writing it', async () => {
    const { useCases, id } = await requestAndPick();
    const save = vi.spyOn(repository, 'save');
    clock = afterExpiry;

    const read = await useCases.getQuotation(CALLER, id);

    expect(read.status).toBe('expired');
    // The moment it expired, not the moment it was read.
    expect(read.updatedAt).toEqual(expiresAt);
    expect(save).not.toHaveBeenCalled();
    expect((await repository.findById(id))?.status).toBe('quoted');
  });

  it('persists expiry when it refuses a selection because of it', async () => {
    const { useCases, id, quoteId } = await requestAndPick();
    clock = afterExpiry;

    await expect(useCases.selectQuote(CALLER, { quotationId: id, quoteId })).rejects.toMatchObject({
      code: 'QUOTE_EXPIRED',
    });

    expect((await repository.findById(id))?.snapshot()).toMatchObject({
      status: 'expired',
      selectedQuoteId: null,
      updatedAt: expiresAt,
      version: 2,
    });
    await expect(useCases.selectQuote(CALLER, { quotationId: id, quoteId })).rejects.toMatchObject({
      code: 'QUOTE_EXPIRED',
    });
  });

  /** Makes another change win just before the next save. */
  function loseNextSave(id: string, change: (concurrent: Quotation) => void) {
    const save = repository.save.bind(repository);
    vi.spyOn(repository, 'save').mockImplementationOnce(async (stale) => {
      const concurrent = (await repository.findById(id))!;
      change(concurrent);
      await save(concurrent);
      return save(stale);
    });
  }

  it('still answers QUOTE_EXPIRED when another request persisted the expiry first', async () => {
    const { useCases, id, quoteId } = await requestAndPick();
    loseNextSave(id, (concurrent) => concurrent.expireIfDue(afterExpiry));
    clock = afterExpiry;

    await expect(useCases.selectQuote(CALLER, { quotationId: id, quoteId })).rejects.toMatchObject({
      code: 'QUOTE_EXPIRED',
    });
    expect((await repository.findById(id))?.snapshot()).toMatchObject({
      status: 'expired',
      version: 2,
    });
  });

  it('does not overwrite a selection that won against persisting the expiry', async () => {
    const { useCases, id, quoteId } = await requestAndPick();
    loseNextSave(id, (concurrent) => concurrent.select(quoteId, T0));
    clock = afterExpiry;

    await expect(useCases.selectQuote(CALLER, { quotationId: id, quoteId })).rejects.toMatchObject({
      code: 'QUOTATION_ALREADY_SELECTED',
    });
    expect((await repository.findById(id))?.status).toBe('selected');
  });

  it.each(['cancelled', 'shipped'] as const)(
    'refuses a selection when the order became %s, and stores nothing',
    async (status) => {
      const { useCases, id, quoteId } = await requestAndPick();
      current = order({ status });

      await expect(
        useCases.selectQuote(CALLER, { quotationId: id, quoteId }),
      ).rejects.toMatchObject({
        code: 'ORDER_NOT_QUOTABLE',
      });
      expect((await repository.findById(id))?.snapshot()).toMatchObject({
        status: 'quoted',
        selectedQuoteId: null,
        version: 1,
      });
    },
  );

  it('answers not found for unknown quotations', async () => {
    const useCases = build();
    await expect(useCases.getQuotation(CALLER, 'x')).rejects.toMatchObject({ kind: 'not_found' });
    await expect(
      useCases.selectQuote(CALLER, { quotationId: 'x', quoteId: 'y' }),
    ).rejects.toMatchObject({
      kind: 'not_found',
    });
  });

  it('lists with filters that take quote validity into account', async () => {
    const useCases = build();
    const { id } = await useCases.requestQuotation(CALLER, { orderId: ORDER_ID });
    const list = (status?: 'quoted' | 'expired') =>
      useCases.listQuotations(CALLER, { orderId: ORDER_ID, status, limit: 10, offset: 0 });

    expect((await list('quoted')).total).toBe(1);
    expect((await list('expired')).total).toBe(0);

    // A quote is no longer valid at the very instant of its `validUntil`.
    clock = expiresAt;
    expect(await list('quoted')).toEqual({ items: [], total: 0 });
    const expired = await list('expired');
    expect(expired.total).toBe(1);
    expect(expired.items.map((q) => [q.id, q.status])).toEqual([[id, 'expired']]);
    expect((await list()).items[0]?.status).toBe('expired');
    expect((await repository.findById(id))?.status).toBe('quoted');
    expect(
      (await useCases.listQuotations(CALLER, { orderId: 'other', limit: 10, offset: 0 })).total,
    ).toBe(0);
  });
});
