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
  loadOccurrencesMetric,
  loadOrdersMetric,
  loadShipmentsMetric,
  onTimePercent,
  type Counts,
  type OccurrenceCountKey,
  type OrdersMetric,
  type ShipmentsMetric,
} from './metrics';

// `ErrorState` has a retry button that uses the router.
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const text = (html: string) => html.replace(/&#x27;/g, "'").replace(/ /g, ' ');

/** A fake API answering each summary endpoint with the given body (or response). */
function apiAnswering(bodies: Record<string, unknown>) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (input) => {
    const body = bodies[new URL(String(input)).pathname];
    if (body instanceof Response) return body;
    return new Response(JSON.stringify(body), { status: 200 });
  });
  return { fetch, api: createApiClient({ baseUrl: 'http://api.test', fetch }) };
}

const DAY = {
  from: new Date('2026-12-16T03:00:00.000Z'),
  to: new Date('2026-12-17T03:00:00.000Z'),
};
const WEEK = {
  from: new Date('2026-12-10T03:00:00.000Z'),
  to: new Date('2026-12-17T03:00:00.000Z'),
};
const iso = ({ from, to }: { from: Date; to: Date }) => ({
  from: from.toISOString(),
  to: to.toISOString(),
});
const none = { low: 0, medium: 0, high: 0, critical: 0 };

describe('loading the metrics', () => {
  it('reads the orders from one summary request for the period', async () => {
    const { fetch, api } = apiAnswering({
      '/api/v1/orders/summary': {
        byStatus: { received: 9, pending_data: 3, ready_to_ship: 1234, shipped: 9, cancelled: 9 },
        received: { period: iso(DAY), count: 7 },
      },
    });

    await expect(loadOrdersMetric(api, DAY)).resolves.toEqual({
      ok: true,
      data: {
        waiting: { pending_data: 3, ready_to_ship: 1234 },
        received: { period: DAY, count: 7 },
      },
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]?.[0]).toBe(
      'http://api.test/api/v1/orders/summary?from=2026-12-16T03%3A00%3A00.000Z&to=2026-12-17T03%3A00%3A00.000Z',
    );
  });

  it('keeps only active shipment statuses, with the deliveries of the period', async () => {
    const { fetch, api } = apiAnswering({
      '/api/v1/shipments/summary': {
        byStatus: {
          created: 1,
          dispatched: 2,
          in_transit: 3,
          out_for_delivery: 4,
          delivered: 50,
          returning: 5,
          returned: 6,
          lost: 7,
          cancelled: 8,
        },
        delivered: { period: iso(WEEK), count: 25, onTime: 23 },
      },
    });

    await expect(loadShipmentsMetric(api, WEEK)).resolves.toEqual({
      ok: true,
      data: {
        active: { created: 1, dispatched: 2, in_transit: 3, out_for_delivery: 4, returning: 5 },
        delivered: { period: WEEK, count: 25, onTime: 23 },
      },
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps only unresolved occurrences, by status and severity', async () => {
    const { fetch, api } = apiAnswering({
      '/api/v1/occurrences/summary': {
        byStatus: {
          open: { ...none, critical: 4 },
          in_progress: { ...none, low: 1 },
          resolved: { ...none, high: 9 },
          closed: { ...none, high: 9 },
        },
      },
    });

    const result = await loadOccurrencesMetric(api);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      ok: true,
      data: occurrenceCounts({ 'open.critical': 4, 'in_progress.low': 1 }),
    });
  });

  it('turns an API failure into a failed metric', async () => {
    const { api } = apiAnswering({
      '/api/v1/shipments/summary': new Response(
        JSON.stringify({ error: { code: 'X', message: 'down', requestId: 'r' } }),
        { status: 503 },
      ),
    });

    await expect(loadShipmentsMetric(api, WEEK)).resolves.toMatchObject({
      ok: false,
      failure: { kind: 'unavailable' },
    });
  });
});

describe('onTimePercent', () => {
  it('rounds down, so one late delivery never shows as 100%', () => {
    expect(onTimePercent({ count: 25, onTime: 23 })).toBe(92);
    expect(onTimePercent({ count: 200, onTime: 199 })).toBe(99);
    expect(onTimePercent({ count: 3, onTime: 3 })).toBe(100);
  });

  it('has no value without deliveries', () => {
    expect(onTimePercent({ count: 0, onTime: 0 })).toBeNull();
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

const orders = (overrides: Partial<OrdersMetric> = {}): OrdersMetric => ({
  waiting: { pending_data: 3, ready_to_ship: 1234 },
  received: { period: DAY, count: 7 },
  ...overrides,
});
const shipments = (overrides: Partial<ShipmentsMetric> = {}): ShipmentsMetric => ({
  active: { created: 1, dispatched: 2, in_transit: 3, out_for_delivery: 0, returning: 1 },
  delivered: { period: WEEK, count: 25, onTime: 23 },
  ...overrides,
});

describe('metric cards', () => {
  it('shows the waiting orders, formatted, with links to the filtered list', () => {
    const html = text(renderToStaticMarkup(<WaitingOrdersCard {...orders()} icon={Package} />));

    expect(html).toContain('Orders waiting for action');
    expect(html).toContain('1.237');
    expect(html).toContain('href="/orders?status=pending_data"');
    expect(html).toContain('href="/orders?status=ready_to_ship"');
    expect(html).toContain('Pending data');
  });

  it('shows the orders received today with the day and time zone', () => {
    const html = text(renderToStaticMarkup(<WaitingOrdersCard {...orders()} icon={Package} />));

    expect(html).toContain('Received today');
    expect(html).toMatch(/Received today<\/span><span[^>]*>7</);
    expect(html).toContain('16 Dec 2026, America/Sao_Paulo time');
  });

  it('shows active shipments by status with links', () => {
    const html = text(renderToStaticMarkup(<ActiveShipmentsCard {...shipments()} icon={Truck} />));

    expect(html).toContain('aria-label="Active shipments: 7"');
    expect(html).toContain('href="/shipments?status=in_transit"');
    expect(html).toContain('Out for delivery');
  });

  it('shows on-time delivery over the last 7 days, with what it is made of', () => {
    const html = text(renderToStaticMarkup(<ActiveShipmentsCard {...shipments()} icon={Truck} />));

    expect(html).toContain('Delivered on time, last 7 days');
    expect(html).toContain('92%');
    expect(html).toContain('23 of 25 delivered by the promised date');
    expect(html).toContain('10–16 Dec 2026, America/Sao_Paulo time');
  });

  it('shows no percentage when nothing was delivered', () => {
    const html = text(
      renderToStaticMarkup(
        <ActiveShipmentsCard
          {...shipments({ delivered: { period: WEEK, count: 0, onTime: 0 } })}
          icon={Truck}
        />,
      ),
    );

    expect(html).toContain('—');
    expect(html).toContain('No shipment delivered');
    expect(html).not.toContain('%');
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
      <WaitingOrdersCard
        key="o"
        {...orders({ waiting: { pending_data: 0, ready_to_ship: 0 } })}
        icon={Package}
      />,
      'No order is waiting',
    ],
    [
      'shipments',
      <ActiveShipmentsCard
        key="s"
        {...shipments({
          active: { created: 0, dispatched: 0, in_transit: 0, out_for_delivery: 0, returning: 0 },
        })}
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
