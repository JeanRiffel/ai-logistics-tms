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
  loadOccurrencesMetric,
  loadOrdersMetric,
  loadShipmentsMetric,
} from '@/features/dashboard/metrics';
import { getApiClient } from '@/lib/api/server';
import { lastDays, OPERATIONS_TIME_ZONE, today, type Period } from '@/lib/time/operations-period';

export const metadata: Metadata = { title: 'Dashboard' };

export default async function DashboardPage() {
  // Counts and health are per request; opt out of static prerendering.
  await connection();
  const loadedAt = new Date();
  const now = loadedAt.toISOString();
  const received = today(loadedAt);
  const delivered = lastDays(7, loadedAt);

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Operations overview</h1>
        <p className="text-sm text-muted-foreground">
          Current workload across orders, shipments and occurrences when the page was loaded (
          <LocalDateTime value={now} />
          ). &ldquo;Today&rdquo; and &ldquo;last 7 days&rdquo; are whole days in{' '}
          {OPERATIONS_TIME_ZONE} time. Select a number to see those records.
        </p>
      </div>

      {/* Each metric loads and fails on its own, so one API failure does not hide the others. */}
      <section
        aria-label="Business indicators"
        className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3"
      >
        <Suspense fallback={<MetricSkeleton metric="orders" icon={Package} />}>
          <WaitingOrders received={received} />
        </Suspense>
        <Suspense fallback={<MetricSkeleton metric="shipments" icon={Truck} />}>
          <ActiveShipments delivered={delivered} />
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
              The large numbers describe the current state, so they have no time window: an order
              counts while it is waiting, a shipment while it is under way, an occurrence until it
              is resolved.
            </p>
            <p>
              Below them, orders received today and on-time delivery cover whole days in{' '}
              {OPERATIONS_TIME_ZONE} time. A delivery is on time when it arrives by the date
              promised when its shipment was created; the percentage is rounded down.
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

// Outside `callApi` (inside the load functions): a configuration error must fail the request.

async function WaitingOrders({ received }: { received: Period }) {
  const result = await loadOrdersMetric(getApiClient(), received);
  return result.ok ? (
    <WaitingOrdersCard {...result.data} icon={Package} />
  ) : (
    <MetricErrorCard metric="orders" icon={Package} failure={result.failure} />
  );
}

async function ActiveShipments({ delivered }: { delivered: Period }) {
  const result = await loadShipmentsMetric(getApiClient(), delivered);
  return result.ok ? (
    <ActiveShipmentsCard {...result.data} icon={Truck} />
  ) : (
    <MetricErrorCard metric="shipments" icon={Truck} failure={result.failure} />
  );
}

async function UnresolvedOccurrences() {
  const result = await loadOccurrencesMetric(getApiClient());
  return result.ok ? (
    <UnresolvedOccurrencesCard counts={result.data} icon={TriangleAlert} />
  ) : (
    <MetricErrorCard metric="occurrences" icon={TriangleAlert} failure={result.failure} />
  );
}
