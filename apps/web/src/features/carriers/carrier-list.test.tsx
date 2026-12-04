import type { ListCarriersResponse } from '@tms/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CarrierList } from './carrier-list';

const carrier = {
  id: '3f0c8a54-6a53-4a9b-9a1e-0d8f3f9a2b10',
  legalName: 'Acme Ltda',
  tradeName: 'Acme',
  cnpj: '11222333000181',
  active: false,
  createdAt: '2026-01-10T12:00:00.000Z',
  updatedAt: '2026-01-10T12:00:00.000Z',
};

const render = (page: Partial<ListCarriersResponse>) =>
  renderToStaticMarkup(
    <CarrierList
      page={{ items: [carrier], total: 1, limit: 20, offset: 0, ...page }}
      searchParams={{ active: 'false' }}
    />,
  );

describe('CarrierList', () => {
  it('shows each carrier with a formatted CNPJ and status', () => {
    const html = render({});

    expect(html).toContain('Acme Ltda');
    expect(html).toContain(`href="/carriers/${carrier.id}"`);
    expect(html).toContain('11.222.333/0001-81');
    expect(html).toContain('Inactive');
    expect(html).toContain('1–1 of 1');
  });

  it('links to the next page keeping the filter', () => {
    expect(render({ total: 45 })).toContain('href="/carriers?active=false&amp;offset=20"');
  });

  it('has an empty state', () => {
    expect(render({ items: [], total: 0 })).toContain('No carriers found');
  });

  it('offers the first page when the offset is past the end', () => {
    const html = render({ items: [], total: 3, offset: 40 });

    expect(html).toContain('href="/carriers?active=false"');
    expect(html).not.toContain('No carriers found');
  });
});
