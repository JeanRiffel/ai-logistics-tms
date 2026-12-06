import type { ListShipmentsParams } from '@tms/api-client';
import { ListShipmentsQuerySchema } from '@tms/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { ErrorState } from '@/components/feedback/error-state';
import { FilterLinks } from '@/components/list/filter-links';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ShipmentList } from '@/features/shipments/shipment-list';
import { SHIPMENT_STATUS_FILTERS } from '@/features/shipments/status';
import { callApi } from '@/lib/api/load';
import { getApiClient } from '@/lib/api/server';
import { hrefWith, parseListQuery, type SearchParams } from '@/lib/url-state';

export const metadata: Metadata = { title: 'Shipments' };

const PAGE_SIZE = '20';

export default async function ShipmentsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const query = parseListQuery(ListShipmentsQuerySchema, { limit: PAGE_SIZE, ...params });

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Shipments</h1>
        <p className="text-sm text-muted-foreground">
          A shipment is created from a quotation with a selected quote.
        </p>
      </div>

      {query.orderId && (
        <p className="text-sm">
          Showing the shipments of{' '}
          <Link href={`/orders/${query.orderId}`} className="underline">
            one order
          </Link>
          .{' '}
          <Link
            href={hrefWith('/shipments', params, { orderId: undefined, offset: undefined })}
            className="underline"
          >
            Show all
          </Link>
        </p>
      )}

      <Card>
        <CardHeader>
          <FilterLinks
            label="Filter by status"
            param="status"
            pathname="/shipments"
            searchParams={params}
            current={query.status}
            options={SHIPMENT_STATUS_FILTERS}
          />
        </CardHeader>
        <CardContent>
          <Suspense key={JSON.stringify(query)} fallback={<ListSkeleton />}>
            <ShipmentResults query={query} searchParams={params} />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}

async function ShipmentResults({
  query,
  searchParams,
}: {
  query: ListShipmentsParams;
  searchParams: SearchParams;
}) {
  // Outside `callApi`: a configuration error must fail the request.
  const api = getApiClient();
  const result = await callApi('shipments.list', () => api.shipments.list(query));

  return result.ok ? (
    <ShipmentList page={result.data} searchParams={searchParams} />
  ) : (
    <ErrorState failure={result.failure} />
  );
}

function ListSkeleton() {
  return (
    <div role="status" aria-label="Loading shipments" className="space-y-3">
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-2/3" />
    </div>
  );
}
