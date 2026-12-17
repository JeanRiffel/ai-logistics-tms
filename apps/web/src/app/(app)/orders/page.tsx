import { getPermissions } from '@/lib/auth/permissions';
import type { ListOrdersParams } from '@tms/api-client';
import { ListOrdersQuerySchema } from '@tms/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { ErrorState } from '@/components/feedback/error-state';
import { FilterLinks } from '@/components/list/filter-links';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { OrderList } from '@/features/orders/order-list';
import { ORDER_STATUS_FILTERS } from '@/features/orders/status';
import { callApi } from '@/lib/api/load';
import { getApiClient } from '@/lib/api/server';
import { parseListQuery, type SearchParams } from '@/lib/url-state';

export const metadata: Metadata = { title: 'Orders' };

const PAGE_SIZE = '20';

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const query = parseListQuery(ListOrdersQuerySchema, { limit: PAGE_SIZE, ...params });
  const permissions = await getPermissions();

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Orders</h1>
          <p className="text-sm text-muted-foreground">E-commerce orders to be shipped.</p>
        </div>
        {permissions.has('orders:write') && (
          <Button asChild>
            <Link href="/orders/new">New order</Link>
          </Button>
        )}
      </div>

      <Card>
        <CardHeader>
          <FilterLinks
            label="Filter by status"
            param="status"
            pathname="/orders"
            searchParams={params}
            current={query.status}
            options={ORDER_STATUS_FILTERS}
          />
        </CardHeader>
        <CardContent>
          <Suspense key={JSON.stringify(query)} fallback={<ListSkeleton />}>
            <OrderResults query={query} searchParams={params} />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}

async function OrderResults({
  query,
  searchParams,
}: {
  query: ListOrdersParams;
  searchParams: SearchParams;
}) {
  // Outside `callApi`: a configuration error must fail the request.
  const api = getApiClient();
  const result = await callApi('orders.list', () => api.orders.list(query));

  return result.ok ? (
    <OrderList page={result.data} searchParams={searchParams} />
  ) : (
    <ErrorState failure={result.failure} />
  );
}

function ListSkeleton() {
  return (
    <div role="status" aria-label="Loading orders" className="space-y-3">
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-2/3" />
    </div>
  );
}
