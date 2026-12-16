import type { ApiClient } from '@tms/api-client';
import { OCCURRENCE_SEVERITIES, type Occurrence, type Order, type Shipment } from '@tms/shared';
import { callApi, type ApiResult } from '@/lib/api/load';
import { toQuery, type Period } from '@/lib/time/operations-period';

/**
 * Dashboard metrics, read from one summary request per module (`GET /<module>/summary`): the API
 * counts in the database over every record, so each number is exact and never derived from a page
 * of items. Definitions, sources and time windows:
 * docs/specifications/dashboard-001-operational-metrics.md.
 */

/** Orders that still need someone to act before they can ship. */
export const WAITING_ORDER_STATUSES = [
  'pending_data',
  'ready_to_ship',
] as const satisfies readonly Order['status'][];

/** Shipments not in a final state (delivered, returned, lost, cancelled). */
export const ACTIVE_SHIPMENT_STATUSES = [
  'created',
  'dispatched',
  'in_transit',
  'out_for_delivery',
  'returning',
] as const satisfies readonly Shipment['status'][];

/** Occurrences nobody has resolved yet. */
export const UNRESOLVED_OCCURRENCE_STATUSES = [
  'open',
  'in_progress',
] as const satisfies readonly Occurrence['status'][];

export type Counts<K extends string> = Record<K, number>;

/** A count over a period, with the period the API applied (`to` excluded). */
export interface WindowedCount {
  period: Period;
  count: number;
}

export interface OrdersMetric {
  waiting: Counts<(typeof WAITING_ORDER_STATUSES)[number]>;
  /** Orders received in the period, usually today. */
  received: WindowedCount;
}

export interface ShipmentsMetric {
  active: Counts<(typeof ACTIVE_SHIPMENT_STATUSES)[number]>;
  /** Shipments delivered in the period, and of those, by their promised date. */
  delivered: WindowedCount & { onTime: number };
}

export type OccurrenceCountKey =
  `${(typeof UNRESOLVED_OCCURRENCE_STATUSES)[number]}.${Occurrence['severity']}`;

function pick<K extends string>(counts: Record<K, number>, keys: readonly K[]): Counts<K> {
  return Object.fromEntries(keys.map((key) => [key, counts[key]])) as Counts<K>;
}

const toPeriod = ({ from, to }: { from: string; to: string }): Period => ({
  from: new Date(from),
  to: new Date(to),
});

/** One request: orders by status now, and those received in `received`. */
export async function loadOrdersMetric(
  api: Pick<ApiClient, 'orders'>,
  received: Period,
): Promise<ApiResult<OrdersMetric>> {
  const result = await callApi('dashboard.orders', () => api.orders.summary(toQuery(received)));
  if (!result.ok) return result;
  const summary = result.data;
  return {
    ok: true,
    data: {
      waiting: pick(summary.byStatus, WAITING_ORDER_STATUSES),
      received: { period: toPeriod(summary.received.period), count: summary.received.count },
    },
  };
}

/** One request: shipments by status now, and those delivered in `delivered`. */
export async function loadShipmentsMetric(
  api: Pick<ApiClient, 'shipments'>,
  delivered: Period,
): Promise<ApiResult<ShipmentsMetric>> {
  const result = await callApi('dashboard.shipments', () =>
    api.shipments.summary(toQuery(delivered)),
  );
  if (!result.ok) return result;
  const summary = result.data;
  return {
    ok: true,
    data: {
      active: pick(summary.byStatus, ACTIVE_SHIPMENT_STATUSES),
      delivered: { ...summary.delivered, period: toPeriod(summary.delivered.period) },
    },
  };
}

/** One request: unresolved occurrences by status and severity. */
export async function loadOccurrencesMetric(
  api: Pick<ApiClient, 'occurrences'>,
): Promise<ApiResult<Counts<OccurrenceCountKey>>> {
  const result = await callApi('dashboard.occurrences', () => api.occurrences.summary());
  if (!result.ok) return result;
  const counts = {} as Counts<OccurrenceCountKey>;
  for (const status of UNRESOLVED_OCCURRENCE_STATUSES) {
    for (const severity of OCCURRENCE_SEVERITIES) {
      counts[`${status}.${severity}`] = result.data.byStatus[status][severity];
    }
  }
  return { ok: true, data: counts };
}

/** Whole percent of on-time deliveries, rounded down so a late delivery never shows as 100%. */
export function onTimePercent({ count, onTime }: { count: number; onTime: number }): number | null {
  return count === 0 ? null : Math.floor((onTime * 100) / count);
}

export function sum(counts: Record<string, number>): number {
  return Object.values(counts).reduce((total, count) => total + count, 0);
}
