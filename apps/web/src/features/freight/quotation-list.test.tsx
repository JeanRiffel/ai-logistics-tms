import type { ListQuotationsResponse } from '@tms/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { QuotationList } from './quotation-list';
import { QUOTATION_STATUS_FILTERS } from './status';
import { failedQuote, quotationResponse, validQuote } from './testing';

const render = (page: Partial<ListQuotationsResponse>) =>
  renderToStaticMarkup(
    <QuotationList
      page={{ items: [quotationResponse], total: 1, limit: 20, offset: 0, ...page }}
      searchParams={{ status: 'quoted' }}
    />,
  ).replace(/\u00a0/g, ' ');

describe('QuotationList', () => {
  it('links each quotation and its order, with the lowest price', () => {
    const html = render({});

    expect(html).toContain(`href="/freight/${quotationResponse.id}"`);
    expect(html).toContain(`href="/orders/${quotationResponse.orderId}"`);
    expect(html).toContain('from R$ 25,90');
    expect(html).toContain('CEP 01310-100');
  });

  it('shows no price when every carrier failed', () => {
    const html = render({
      items: [{ ...quotationResponse, status: 'no_quote', quotes: [failedQuote] }],
    });

    expect(html).not.toContain('R$');
    expect(html).toContain('No quote');
  });

  it('shows the selected price', () => {
    const html = render({
      items: [{ ...quotationResponse, status: 'selected', selectedQuoteId: validQuote.id }],
    });

    expect(html).toContain('R$ 25,90');
    expect(html).not.toContain('from R$');
  });

  it('has an empty state', () => {
    expect(render({ items: [], total: 0 })).toContain('No quotations found');
  });

  it('offers only statuses the API stores', () => {
    expect(QUOTATION_STATUS_FILTERS.map((option) => option.value)).toEqual([
      undefined,
      'quoted',
      'selected',
      'no_quote',
      'expired',
    ]);
  });
});
