import type { ListQuotationsParams } from '@tms/api-client';
import { ListQuotationsQuerySchema } from '@tms/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { ErrorState } from '@/components/feedback/error-state';
import { FilterLinks } from '@/components/list/filter-links';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { QuotationList } from '@/features/freight/quotation-list';
import { QUOTATION_STATUS_FILTERS } from '@/features/freight/status';
import { callApi } from '@/lib/api/load';
import { getApiClient } from '@/lib/api/server';
import { hrefWith, parseListQuery, type SearchParams } from '@/lib/url-state';

export const metadata: Metadata = { title: 'Freight quotes' };

const PAGE_SIZE = '20';

export default async function FreightPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const query = parseListQuery(ListQuotationsQuerySchema, { limit: PAGE_SIZE, ...params });

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Freight quotes</h1>
        <p className="text-sm text-muted-foreground">
          Quotations are requested from an order that is ready to ship.
        </p>
      </div>

      {query.orderId && (
        <p className="text-sm">
          Showing the quotations of{' '}
          <Link href={`/orders/${query.orderId}`} className="underline">
            one order
          </Link>
          .{' '}
          <Link
            href={hrefWith('/freight', params, { orderId: undefined, offset: undefined })}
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
            pathname="/freight"
            searchParams={params}
            current={query.status}
            options={QUOTATION_STATUS_FILTERS}
          />
        </CardHeader>
        <CardContent>
          <Suspense key={JSON.stringify(query)} fallback={<ListSkeleton />}>
            <QuotationResults query={query} searchParams={params} />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}

async function QuotationResults({
  query,
  searchParams,
}: {
  query: ListQuotationsParams;
  searchParams: SearchParams;
}) {
  // Outside `callApi`: a configuration error must fail the request.
  const api = getApiClient();
  const result = await callApi('quotations.list', () => api.quotations.list(query));

  return result.ok ? (
    <QuotationList page={result.data} searchParams={searchParams} />
  ) : (
    <ErrorState failure={result.failure} />
  );
}

function ListSkeleton() {
  return (
    <div role="status" aria-label="Loading quotations" className="space-y-3">
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-2/3" />
    </div>
  );
}
