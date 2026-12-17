import { getPermissions } from '@/lib/auth/permissions';
import type { ListCarriersParams } from '@tms/api-client';
import { ListCarriersQuerySchema } from '@tms/shared';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ErrorState } from '@/components/feedback/error-state';
import { FilterLinks } from '@/components/list/filter-links';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { CarrierList } from '@/features/carriers/carrier-list';
import { RegisterCarrierForm } from '@/features/carriers/register-carrier-form';
import { callApi } from '@/lib/api/load';
import { getApiClient } from '@/lib/api/server';
import { parseListQuery, type SearchParams } from '@/lib/url-state';

export const metadata: Metadata = { title: 'Carriers' };

const PAGE_SIZE = '20';

export default async function CarriersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  // Reading `searchParams` also makes the page render per request.
  const params = await searchParams;
  const query = parseListQuery(ListCarriersQuerySchema, { limit: PAGE_SIZE, ...params });
  const canWrite = (await getPermissions()).has('carriers:write');

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Carriers</h1>
        <p className="text-sm text-muted-foreground">Transportation companies used for freight.</p>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        <Card className={canWrite ? 'lg:col-span-2' : 'lg:col-span-3'}>
          <CardHeader>
            <CardTitle>Registry</CardTitle>
            <FilterLinks
              label="Filter by status"
              param="active"
              pathname="/carriers"
              searchParams={params}
              current={query.active === undefined ? undefined : String(query.active)}
              options={[
                { label: 'All', value: undefined },
                { label: 'Active', value: 'true' },
                { label: 'Inactive', value: 'false' },
              ]}
            />
          </CardHeader>
          <CardContent>
            {/* Keyed by the query, so changing filter or page shows the skeleton again. */}
            <Suspense key={JSON.stringify(query)} fallback={<ListSkeleton />}>
              <CarrierResults query={query} searchParams={params} />
            </Suspense>
          </CardContent>
        </Card>

        {canWrite && (
          <Card>
            <CardHeader>
              <CardTitle>Register a carrier</CardTitle>
            </CardHeader>
            <CardContent>
              <RegisterCarrierForm />
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

async function CarrierResults({
  query,
  searchParams,
}: {
  query: ListCarriersParams;
  searchParams: SearchParams;
}) {
  // Outside `callApi`: a configuration error must fail the request.
  const api = getApiClient();
  const result = await callApi('carriers.list', () => api.carriers.list(query));

  return result.ok ? (
    <CarrierList page={result.data} searchParams={searchParams} />
  ) : (
    <ErrorState failure={result.failure} />
  );
}

function ListSkeleton() {
  return (
    <div role="status" aria-label="Loading carriers" className="space-y-3">
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-2/3" />
    </div>
  );
}
