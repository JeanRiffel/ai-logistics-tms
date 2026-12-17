import { getPermissions } from '@/lib/auth/permissions';
import type { ListOccurrencesParams } from '@tms/api-client';
import { ListOccurrencesQuerySchema } from '@tms/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { ErrorState } from '@/components/feedback/error-state';
import { FilterLinks } from '@/components/list/filter-links';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { OccurrenceList } from '@/features/occurrences/occurrence-list';
import { OccurrenceSearchForm } from '@/features/occurrences/occurrence-search-form';
import {
  OCCURRENCE_SEVERITY_FILTERS,
  OCCURRENCE_STATUS_FILTERS,
  OCCURRENCE_TYPE_FILTERS,
} from '@/features/occurrences/status';
import { callApi } from '@/lib/api/load';
import { getApiClient } from '@/lib/api/server';
import { parseListQuery, type SearchParams } from '@/lib/url-state';

export const metadata: Metadata = { title: 'Occurrences' };

const PAGE_SIZE = '20';
const PATHNAME = '/occurrences';

export default async function OccurrencesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const query = parseListQuery(ListOccurrencesQuerySchema, { limit: PAGE_SIZE, ...params });
  const filtered = Boolean(
    query.shipmentId || query.status || query.type || query.severity || query.assignee,
  );
  const newHref = query.shipmentId
    ? `${PATHNAME}/new?shipmentId=${query.shipmentId}`
    : `${PATHNAME}/new`;

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Occurrences</h1>
          <p className="text-sm text-muted-foreground">
            Delivery problems being handled, newest first.
          </p>
        </div>
        <Button asChild>
          <Link href={newHref}>Open occurrence</Link>
        </Button>
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3">
          <FilterLinks
            label="Filter by status"
            param="status"
            pathname={PATHNAME}
            searchParams={params}
            current={query.status}
            options={OCCURRENCE_STATUS_FILTERS}
          />
          <FilterLinks
            label="Filter by severity"
            param="severity"
            pathname={PATHNAME}
            searchParams={params}
            current={query.severity}
            options={OCCURRENCE_SEVERITY_FILTERS}
          />
          <FilterLinks
            label="Filter by type"
            param="type"
            pathname={PATHNAME}
            searchParams={params}
            current={query.type}
            options={OCCURRENCE_TYPE_FILTERS}
          />
          <OccurrenceSearchForm
            searchParams={params}
            invalidShipmentId={Boolean(params.shipmentId) && !query.shipmentId}
          />
        </CardHeader>
        <CardContent>
          <Suspense key={JSON.stringify(query)} fallback={<ListSkeleton />}>
            <OccurrenceResults query={query} searchParams={params} filtered={filtered} />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}

async function OccurrenceResults({
  query,
  searchParams,
  filtered,
}: {
  query: ListOccurrencesParams;
  searchParams: SearchParams;
  filtered: boolean;
}) {
  // Outside `callApi`: a configuration error must fail the request.
  const api = getApiClient();
  const result = await callApi('occurrences.list', () => api.occurrences.list(query));
  const canOpen = (await getPermissions()).has('occurrences:write');

  return result.ok ? (
    <OccurrenceList
      page={result.data}
      searchParams={searchParams}
      filtered={filtered}
      canOpen={canOpen}
    />
  ) : (
    <ErrorState failure={result.failure} />
  );
}

function ListSkeleton() {
  return (
    <div role="status" aria-label="Loading occurrences" className="space-y-3">
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-2/3" />
    </div>
  );
}
