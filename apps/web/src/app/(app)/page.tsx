import { Package, TriangleAlert, Truck } from 'lucide-react';
import type { Metadata } from 'next';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { ApiStatusCard, ApiStatusCardSkeleton } from '@/components/dashboard/api-status-card';
import { LocalDateTime } from '@/components/local-date-time';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  ActiveShipmentsCard,
  MetricErrorCard,
  MetricSkeleton,
  UnresolvedOccurrencesCard,
  WaitingOrdersCard,
} from '@/features/dashboard/metric-cards';
import {
  COUNTS_MAX_AGE_SECONDS,
  countActiveShipments,
  countUnresolvedOccurrences,
  countWaitingOrders,
} from '@/features/dashboard/metrics';
import { cachedRead } from '@/lib/api/read-cache';
import { getApiClient } from '@/lib/api/server';

export const metadata: Metadata = { title: 'Dashboard' };

export default async function DashboardPage() {
  // Counts and health are per request; opt out of static prerendering.
  await connection();
  const now = new Date().toISOString();

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Operations overview</h1>
        <p className="text-sm text-muted-foreground">
          Current workload across orders, shipments and occurrences, as of the page load (
          <LocalDateTime value={now} />
          ). Counts are reused for up to {COUNTS_MAX_AGE_SECONDS} seconds and taken again after any
          change made in this app. Select a number to see those records.
        </p>
      </div>

      {/* Each metric loads and fails on its own, so one API failure does not hide the others. */}
      <section
        aria-label="Business indicators"
        className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3"
      >
        <Suspense fallback={<MetricSkeleton metric="orders" icon={Package} />}>
          <WaitingOrders />
        </Suspense>
        <Suspense fallback={<MetricSkeleton metric="shipments" icon={Truck} />}>
          <ActiveShipments />
        </Suspense>
        <Suspense fallback={<MetricSkeleton metric="occurrences" icon={TriangleAlert} />}>
          <UnresolvedOccurrences />
        </Suspense>
      </section>

      <section
        aria-label="Platform and data"
        className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3"
      >
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>About these numbers</CardTitle>
            <CardDescription>
              Every figure is a count the API makes over all matching records, not a sample.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>
              They describe the current state, so they have no time window: an order counts while it
              is waiting, a shipment while it is under way, an occurrence until it is resolved.
            </p>
            <p>
              Orders received today and on-time delivery are not shown: the API has no date filter
              or delivery aggregate yet, and estimating them from pages of records would mislead.
            </p>
          </CardContent>
        </Card>

        {/* Platform health stays apart from business indicators. */}
        <Suspense fallback={<ApiStatusCardSkeleton />}>
          <ApiStatusCard />
        </Suspense>
      </section>
    </div>
  );
}

// Outside `callApi` (inside the count functions): a configuration error must fail the request.
// Counts are shared between page loads for a few seconds; see `COUNTS_MAX_AGE_SECONDS`.
const COUNTS_MAX_AGE_MS = COUNTS_MAX_AGE_SECONDS * 1000;

async function WaitingOrders() {
  const result = await cachedRead('dashboard.orders', COUNTS_MAX_AGE_MS, () =>
    countWaitingOrders(getApiClient()),
  );
  return result.ok ? (
    <WaitingOrdersCard counts={result.data} icon={Package} />
  ) : (
    <MetricErrorCard metric="orders" icon={Package} failure={result.failure} />
  );
}

async function ActiveShipments() {
  const result = await cachedRead('dashboard.shipments', COUNTS_MAX_AGE_MS, () =>
    countActiveShipments(getApiClient()),
  );
  return result.ok ? (
    <ActiveShipmentsCard counts={result.data} icon={Truck} />
  ) : (
    <MetricErrorCard metric="shipments" icon={Truck} failure={result.failure} />
  );
}

async function UnresolvedOccurrences() {
  const result = await cachedRead('dashboard.occurrences', COUNTS_MAX_AGE_MS, () =>
    countUnresolvedOccurrences(getApiClient()),
  );
  return result.ok ? (
    <UnresolvedOccurrencesCard counts={result.data} icon={TriangleAlert} />
  ) : (
    <MetricErrorCard metric="occurrences" icon={TriangleAlert} failure={result.failure} />
  );
}
