import { createApiClient } from '@tms/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestQuotation } from './request-quotation';
import { selectQuote } from './select-quote';
import { quotationResponse, validQuote } from './testing';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

function form(fields: Record<string, string>) {
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) formData.set(name, value);
  return formData;
}

function apiAnswering(status: number, body: unknown) {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
  return { fetch, api: createApiClient({ baseUrl: 'http://api.test', fetch }) };
}

const errorBody = (code: string, message: string) => ({
  error: { code, message, requestId: 'req-1' },
});

describe('requestQuotation', () => {
  it('returns the new quotation to go to', async () => {
    const { fetch, api } = apiAnswering(201, quotationResponse);

    const result = await requestQuotation(api, form({ orderId: quotationResponse.orderId }));

    expect(fetch.mock.calls[0]?.[1]?.body).toBe(
      JSON.stringify({ orderId: quotationResponse.orderId }),
    );
    expect(result).toEqual({ ok: true, quotationId: quotationResponse.id });
  });

  it('shows why the order cannot be quoted', async () => {
    const { api } = apiAnswering(
      422,
      errorBody('ORDER_NOT_QUOTABLE', 'Only a ready_to_ship order can be quoted'),
    );

    await expect(
      requestQuotation(api, form({ orderId: quotationResponse.orderId })),
    ).resolves.toMatchObject({
      ok: false,
      state: { message: 'Only a ready_to_ship order can be quoted.' },
    });
  });

  it('does not call the API for a tampered order id', async () => {
    const { fetch, api } = apiAnswering(201, quotationResponse);

    await expect(requestQuotation(api, form({ orderId: 'abc' }))).resolves.toMatchObject({
      ok: false,
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});

const chosen = { quotationId: quotationResponse.id, quoteId: validQuote.id };

describe('selectQuote', () => {
  it('posts the quote and asks for the page to be read again', async () => {
    const { fetch, api } = apiAnswering(200, quotationResponse);

    const result = await selectQuote(api, form(chosen));

    expect(fetch.mock.calls[0]?.[0]).toBe(
      `http://api.test/api/v1/quotations/${quotationResponse.id}/select`,
    );
    expect(fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ quoteId: validQuote.id }));
    expect(result).toMatchObject({ stale: true, state: { status: 'success' } });
  });

  it.each([
    [422, 'QUOTE_EXPIRED', 'The quote is no longer valid; request a new quotation'],
    [409, 'QUOTATION_ALREADY_SELECTED', 'A quote was already selected for this quotation'],
  ])('shows the API reason for a %i %s', async (status, code, message) => {
    const { api } = apiAnswering(status, errorBody(code, message));

    await expect(selectQuote(api, form(chosen))).resolves.toMatchObject({
      stale: true,
      state: { status: 'error', message: `${message}.`, requestId: 'req-1' },
    });
  });

  it('keeps the page as it is when the outcome is unknown', async () => {
    const api = createApiClient({
      baseUrl: 'http://api.test',
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    });

    const result = await selectQuote(api, form(chosen));

    expect(result.stale).toBe(false);
    expect(result.state.message).toMatch(/may or may not have been saved/);
  });

  it('does not call the API without a quote', async () => {
    const { fetch, api } = apiAnswering(200, quotationResponse);

    await selectQuote(api, form({ quotationId: quotationResponse.id }));

    expect(fetch).not.toHaveBeenCalled();
  });
});
