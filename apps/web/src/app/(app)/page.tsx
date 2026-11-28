import { Bot, Clock, Package, TriangleAlert, Truck } from 'lucide-react';
import type { Metadata } from 'next';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { ApiStatusCard, ApiStatusCardSkeleton } from '@/components/dashboard/api-status-card';
import { KpiCard, type KpiCardProps } from '@/components/dashboard/kpi-card';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export const metadata: Metadata = { title: 'Dashboard' };

// Placeholders until the corresponding modules expose real metrics.
const kpis: KpiCardProps[] = [
  { title: 'Orders today', value: '—', hint: 'Available with the Orders module', icon: Package },
  {
    title: 'Shipments in transit',
    value: '—',
    hint: 'Available with the Shipments module',
    icon: Truck,
  },
  {
    title: 'On-time delivery',
    value: '—',
    hint: 'Available with the Tracking module',
    icon: Clock,
  },
  {
    title: 'Open occurrences',
    value: '—',
    hint: 'Available with the Occurrences module',
    icon: TriangleAlert,
  },
];

export default async function DashboardPage() {
  // Health data is per-request; opt out of static prerendering.
  await connection();

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Operations overview</h1>
        <p className="text-sm text-muted-foreground">
          A consolidated view of orders, shipments and delivery performance.
        </p>
      </div>

      <section aria-label="Key indicators" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <KpiCard key={kpi.title} {...kpi} />
        ))}
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Bot className="size-5" aria-hidden />
              <CardTitle>AI Operations Assistant</CardTitle>
              <Badge variant="outline">Coming soon</Badge>
            </div>
            <CardDescription>
              Investigate delivery problems, analyze carrier performance and execute authorized
              operations using natural language.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex h-40 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
              The assistant will be available once the core logistics modules are in place.
            </div>
          </CardContent>
        </Card>

        <Suspense fallback={<ApiStatusCardSkeleton />}>
          <ApiStatusCard />
        </Suspense>
      </section>
    </div>
  );
}
