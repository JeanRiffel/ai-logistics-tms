import type { ApiClient } from '@tms/api-client';
import { OCCURRENCE_SEVERITIES, type Occurrence, type Order, type Shipment } from '@tms/shared';
import { callApi, type ApiResult } from '@/lib/api/load';

/**
 * Dashboard metrics. Each one is a count of records currently in a state, read from the `total` of
 * a filtered list (`limit=1`): the API counts in the database, so the number is exact and never
 * derived from a page of items. Definitions, sources and time windows:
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

/**
 * How long a metric's counts are reused across page loads (`cachedRead`). One load costs 15 count
 * requests against the API's per-address rate limit, which every web user shares; a write made
 * through the web app clears the cache, so this only delays changes made outside it.
 */
export const COUNTS_MAX_AGE_SECONDS = 15;

export type Counts<K extends string> = Record<K, number>;

/**
 * Runs the counts of one metric together. If any fails, the metric fails as a whole: a total built
 * from some of its parts would be wrong.
 */
async function countAll<K extends string>(
  context: string,
  queries: Record<K, () => Promise<{ total: number }>>,
): Promise<ApiResult<Counts<K>>> {
  const keys = Object.keys(queries) as K[];
  const results = await Promise.all(
    keys.map((key) => callApi(`${context}.${key}`, async () => (await queries[key]()).total)),
  );
  const counts = {} as Counts<K>;
  for (const [index, result] of results.entries()) {
    if (!result.ok) return result;
    counts[keys[index] as K] = result.data;
  }
  return { ok: true, data: counts };
}

const ONE = { limit: 1 } as const;

/** One count query per key. */
function each<K extends string>(
  keys: readonly K[],
  count: (key: K) => Promise<{ total: number }>,
): Record<K, () => Promise<{ total: number }>> {
  const queries = {} as Record<K, () => Promise<{ total: number }>>;
  for (const key of keys) queries[key] = () => count(key);
  return queries;
}

export function countWaitingOrders(api: Pick<ApiClient, 'orders'>) {
  return countAll(
    'dashboard.orders',
    each(WAITING_ORDER_STATUSES, (status) => api.orders.list({ status, ...ONE })),
  );
}

export function countActiveShipments(api: Pick<ApiClient, 'shipments'>) {
  return countAll(
    'dashboard.shipments',
    each(ACTIVE_SHIPMENT_STATUSES, (status) => api.shipments.list({ status, ...ONE })),
  );
}

export type OccurrenceCountKey =
  `${(typeof UNRESOLVED_OCCURRENCE_STATUSES)[number]}.${Occurrence['severity']}`;

/** One count per unresolved status and severity: the list filters one status at a time. */
export function countUnresolvedOccurrences(api: Pick<ApiClient, 'occurrences'>) {
  const queries = {} as Record<OccurrenceCountKey, () => Promise<{ total: number }>>;
  for (const status of UNRESOLVED_OCCURRENCE_STATUSES) {
    for (const severity of OCCURRENCE_SEVERITIES) {
      queries[`${status}.${severity}`] = () => api.occurrences.list({ status, severity, ...ONE });
    }
  }
  return countAll('dashboard.occurrences', queries);
}

export function sum(counts: Record<string, number>): number {
  return Object.values(counts).reduce((total, count) => total + count, 0);
}
