import type { ListOrdersResponse } from '@tms/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OrderDetails } from './order-details';
import { OrderList } from './order-list';
import { ORDER_STATUS_FILTERS } from './status';
import { orderResponse } from './testing';

const list = (page: Partial<ListOrdersResponse>) =>
  renderToStaticMarkup(
    <OrderList
      page={{ items: [orderResponse], total: 1, limit: 20, offset: 0, ...page }}
      searchParams={{ status: 'shipped' }}
    />,
  ).replace(/ /g, ' ');

describe('OrderList', () => {
  it('shows the operational data of each order and links to it', () => {
    const html = list({});

    expect(html).toContain(`href="/orders/${orderResponse.id}"`);
    for (const text of ['PED-1', 'manual', 'Cliente Demo', 'Sao Paulo', 'R$ 139,80']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('Ready to ship');
    expect(html).toContain('2026-01-10 12:00 UTC');
  });

  it('keeps the status filter in the page links', () => {
    expect(list({ total: 45 })).toContain('href="/orders?status=shipped&amp;offset=20"');
  });

  it('distinguishes no orders from a page past the end', () => {
    expect(list({ items: [], total: 0 })).toContain('No orders found');
    expect(list({ items: [], total: 3, offset: 40 })).toContain('Go to the first page');
  });

  it('offers only statuses the API stores', () => {
    expect(ORDER_STATUS_FILTERS.map((option) => option.value)).toEqual([
      undefined,
      'pending_data',
      'ready_to_ship',
      'shipped',
      'cancelled',
    ]);
  });
});

describe('OrderDetails', () => {
  it('shows recipient, address, items and total weight', () => {
    const html = renderToStaticMarkup(<OrderDetails order={orderResponse} />);

    for (const text of ['123.456.789-09', '01310-100', 'BOOK-01', '900 g', '230 × 160 × 40 mm']) {
      expect(html).toContain(text);
    }
  });

  it('does not total an incomplete weight and explains pending data', () => {
    const unmeasured = {
      ...orderResponse.items[0]!,
      weightGrams: null,
      lengthMm: null,
      widthMm: null,
      heightMm: null,
    };

    const html = renderToStaticMarkup(
      <OrderDetails
        order={{
          ...orderResponse,
          status: 'pending_data',
          items: [orderResponse.items[0]!, unmeasured],
        }}
      />,
    );

    expect(html).toContain('Not informed');
    expect(html).not.toContain('900 g');
    expect(html).toContain('cannot be quoted');
  });
});
