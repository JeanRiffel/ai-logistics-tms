import { createApiClient } from '@tms/api-client';
import { Package, TriangleAlert, Truck } from 'lucide-react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toApiFailure } from '@/lib/api/public-error';
import {
  ActiveShipmentsCard,
  MetricErrorCard,
  MetricSkeleton,
  UnresolvedOccurrencesCard,
  WaitingOrdersCard,
} from './metric-cards';
import {
  countActiveShipments,
  countUnresolvedOccurrences,
  countWaitingOrders,
  type Counts,
  type OccurrenceCountKey,
} from './metrics';

// `ErrorState` has a retry button that uses the router.
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const text = (html: string) => html.replace(/&#x27;/g, "'").replace(/ /g, ' ');

/** A fake API whose list endpoints answer `total` from the query string. */
function apiCounting(totalFor: (url: URL) => number | Response) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (input) => {
    const url = new URL(String(input));
    const total = totalFor(url);
    if (total instanceof Response) return total;
    const limit = Number(url.searchParams.get('limit'));
    return new Response(JSON.stringify({ items: [], total, limit, offset: 0 }), { status: 200 });
  });
  return { fetch, api: createApiClient({ baseUrl: 'http://api.test', fetch }) };
}

describe('counts', () => {
  it('reads each waiting order status from the total of a one-item list', async () => {
    const { fetch, api } = apiCounting((url) =>
      url.searchParams.get('status') === 'pending_data' ? 3 : 1234,
    );

    await expect(countWaitingOrders(api)).resolves.toEqual({
      ok: true,
      data: { pending_data: 3, ready_to_ship: 1234 },
    });
    const urls = fetch.mock.calls.map(([input]) => String(input));
    expect(urls).toEqual([
      'http://api.test/api/v1/orders?status=pending_data&limit=1',
      'http://api.test/api/v1/orders?status=ready_to_ship&limit=1',
    ]);
  });

  it('counts every active shipment status and no final one', async () => {
    const { fetch, api } = apiCounting(() => 2);

    const result = await countActiveShipments(api);

    expect(result).toEqual({
      ok: true,
      data: { created: 2, dispatched: 2, in_transit: 2, out_for_delivery: 2, returning: 2 },
    });
    const statuses = fetch.mock.calls.map(([input]) =>
      new URL(String(input)).searchParams.get('status'),
    );
    expect(statuses).not.toContain('delivered');
    expect(statuses).not.toContain('cancelled');
  });

  it('counts unresolved occurrences by status and severity', async () => {
    const { fetch, api } = apiCounting((url) =>
      url.searchParams.get('status') === 'open' && url.searchParams.get('severity') === 'critical'
        ? 4
        : 0,
    );

    const result = await countUnresolvedOccurrences(api);

    expect(fetch).toHaveBeenCalledTimes(8);
    expect(result.ok && result.data['open.critical']).toBe(4);
    expect(result.ok && result.data['in_progress.low']).toBe(0);
    expect(
      fetch.mock.calls.every(([input]) => new URL(String(input)).searchParams.get('limit') === '1'),
    ).toBe(true);
  });

  it('fails the whole metric when one of its counts fails, so no partial total is shown', async () => {
    const { api } = apiCounting((url) =>
      url.searchParams.get('status') === 'in_transit'
        ? new Response(JSON.stringify({ error: { code: 'X', message: 'down', requestId: 'r' } }), {
            status: 503,
          })
        : 5,
    );

    const result = await countActiveShipments(api);

    expect(result).toMatchObject({ ok: false, failure: { kind: 'unavailable' } });
  });
});

const occurrenceCounts = (values: Partial<Counts<OccurrenceCountKey>> = {}) =>
  ({
    'open.low': 0,
    'open.medium': 0,
    'open.high': 0,
    'open.critical': 0,
    'in_progress.low': 0,
    'in_progress.medium': 0,
    'in_progress.high': 0,
    'in_progress.critical': 0,
    ...values,
  }) satisfies Counts<OccurrenceCountKey>;

describe('metric cards', () => {
  it('shows the waiting orders, formatted, with links to the filtered list', () => {
    const html = text(
      renderToStaticMarkup(
        <WaitingOrdersCard counts={{ pending_data: 3, ready_to_ship: 1234 }} icon={Package} />,
      ),
    );

    expect(html).toContain('Orders waiting for action');
    expect(html).toContain('1.237');
    expect(html).toContain('href="/orders?status=pending_data"');
    expect(html).toContain('href="/orders?status=ready_to_ship"');
    expect(html).toContain('Pending data');
  });

  it('shows active shipments by status with links', () => {
    const html = text(
      renderToStaticMarkup(
        <ActiveShipmentsCard
          counts={{ created: 1, dispatched: 2, in_transit: 3, out_for_delivery: 0, returning: 1 }}
          icon={Truck}
        />,
      ),
    );

    expect(html).toContain('aria-label="Active shipments: 7"');
    expect(html).toContain('href="/shipments?status=in_transit"');
    expect(html).toContain('Out for delivery');
  });

  it('shows unresolved occurrences by severity, most severe first, linking each cell', () => {
    const html = text(
      renderToStaticMarkup(
        <UnresolvedOccurrencesCard
          counts={occurrenceCounts({ 'open.critical': 2, 'in_progress.low': 1 })}
          icon={TriangleAlert}
        />,
      ),
    );

    expect(html).toContain('aria-label="Unresolved occurrences: 3"');
    expect(html).toContain('href="/occurrences?status=open&amp;severity=critical"');
    expect(html).toContain('href="/occurrences?status=in_progress&amp;severity=low"');
    expect(html.indexOf('Critical')).toBeLessThan(html.indexOf('Low'));
  });

  it.each([
    [
      'orders',
      <WaitingOrdersCard key="o" counts={{ pending_data: 0, ready_to_ship: 0 }} icon={Package} />,
      'No order is waiting',
    ],
    [
      'shipments',
      <ActiveShipmentsCard
        key="s"
        counts={{ created: 0, dispatched: 0, in_transit: 0, out_for_delivery: 0, returning: 0 }}
        icon={Truck}
      />,
      'No shipment is under way',
    ],
    [
      'occurrences',
      <UnresolvedOccurrencesCard key="u" counts={occurrenceCounts()} icon={TriangleAlert} />,
      'No occurrence is waiting',
    ],
  ])('says plainly when there are no %s', (_name, card, message) => {
    const html = text(renderToStaticMarkup(card));

    expect(html).toContain('>0<');
    expect(html).toContain(message);
    expect(html).not.toContain('href=');
  });

  it('shows a failed metric as an error, without a number', () => {
    const failure = toApiFailure(new Error('not an API error'));
    const html = text(
      renderToStaticMarkup(<MetricErrorCard metric="shipments" icon={Truck} failure={failure} />),
    );

    expect(html).toContain('Active shipments');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('text-3xl');
  });

  it('has a loading state per metric', () => {
    expect(
      renderToStaticMarkup(<MetricSkeleton metric="occurrences" icon={TriangleAlert} />),
    ).toContain('Loading unresolved occurrences');
  });
});
