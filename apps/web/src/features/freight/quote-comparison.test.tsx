// @vitest-environment jsdom
import type { Quotation } from '@tms/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QuoteComparison } from './quote-comparison';
import { failedQuote, quotationResponse, validQuote } from './testing';

const actions = vi.hoisted(() => ({ selectQuoteAction: vi.fn() }));
vi.mock('./actions', () => actions);

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const BEFORE = '2026-01-10T13:00:00.000Z';
const names = { [validQuote.carrierId]: 'Acme', [failedQuote.carrierId]: 'Beta' };

const show = (quotation: Partial<Quotation> = {}, now = BEFORE, canSelect = true) =>
  render(
    <QuoteComparison
      quotation={{ ...quotationResponse, ...quotation }}
      carrierNames={names}
      now={now}
      canSelect={canSelect}
    />,
  );
const rows = () => screen.getAllByRole('row').slice(1);
const selectButtons = () => screen.queryAllByRole('button', { name: /^Select/ });

describe('QuoteComparison', () => {
  it('shows offers and failures, offering selection only for the valid quote', () => {
    show();

    const [offer, failure] = rows().map((row) => row.textContent?.replace(/\u00a0/g, ' '));
    expect(offer).toContain('Acme');
    expect(offer).toContain('R$ 25,90');
    expect(offer).toContain('4 business days');
    expect(failure).toContain('The destination is not covered (NO_COVERAGE)');
    expect(failure).toContain('Failed');
    expect(selectButtons()).toHaveLength(1);
  });

  it('offers no selection to who may not select', () => {
    show({}, BEFORE, false);

    expect(rows()).toHaveLength(2);
    expect(selectButtons()).toHaveLength(0);
  });

  it('keeps the order the API ranked the quotes in', () => {
    const second = { ...validQuote, id: failedQuote.carrierId, serviceName: 'Express', rank: 1 };
    show({ quotes: [second, { ...validQuote, rank: 2 }] });

    expect(rows().map((row) => row.textContent?.slice(0, 1))).toEqual(['1', '2']);
    expect(rows()[0]?.textContent).toContain('Express');
  });

  it('shows a quote past its validity as expired, without a button', () => {
    show({}, validQuote.validUntil!);

    expect(rows()[0]?.textContent).toContain('Expired');
    expect(selectButtons()).toHaveLength(0);
  });

  it.each([
    ['expired', /Every valid quote has expired/],
    ['no_quote', /No carrier returned a valid quote/],
    ['selected', /accepts only one selection/],
  ] as const)('explains why nothing can be selected when %s', (status, notice) => {
    show({ status, selectedQuoteId: status === 'selected' ? validQuote.id : null });

    expect(screen.getByText(notice)).toBeDefined();
    expect(selectButtons()).toHaveLength(0);
  });

  it('submits the chosen quote and shows why the API refused it', async () => {
    actions.selectQuoteAction.mockImplementation(async () => ({
      status: 'error',
      message: 'The quote is no longer valid; request a new quotation.',
      fieldErrors: {},
      values: {},
    }));
    show();

    fireEvent.click(screen.getByRole('button', { name: 'Select Standard from Acme' }));

    // Generous: under a loaded parallel run the default second is not always enough.
    await screen.findByText(/no longer valid/);
    await waitFor(() => expect(actions.selectQuoteAction).toHaveBeenCalledTimes(1));
    const formData = actions.selectQuoteAction.mock.calls[0]?.[1] as FormData;
    expect(formData.get('quoteId')).toBe(validQuote.id);
    expect(formData.get('quotationId')).toBe(quotationResponse.id);
  });
});
