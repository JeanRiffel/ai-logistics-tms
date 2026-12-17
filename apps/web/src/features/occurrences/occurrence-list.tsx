import type { ListOccurrencesResponse } from '@tms/shared';
import Link from 'next/link';
import { EmptyState } from '@/components/feedback/empty-state';
import { Pagination } from '@/components/list/pagination';
import { LocalDateTime } from '@/components/local-date-time';
import { Button } from '@/components/ui/button';
import { hrefWith, type SearchParams } from '@/lib/url-state';
import { OCCURRENCE_TYPE_LABELS, OccurrenceStatusBadge, SeverityBadge } from './status';

const PATHNAME = '/occurrences';
const COLUMNS = ['Opened', 'Type', 'Cause', 'Severity', 'Shipment', 'Owner', 'Status'];

/** Enough of a UUID to tell shipments apart in a table; the link carries the whole id. */
function shortId(id: string): string {
  return id.slice(0, 8);
}

export function OccurrenceList({
  page,
  searchParams,
  filtered,
  canOpen,
}: {
  page: ListOccurrencesResponse;
  searchParams: SearchParams;
  /** Whether any filter is applied, to explain an empty result. */
  filtered: boolean;
  /** Whether to offer opening an occurrence. */
  canOpen: boolean;
}) {
  const { items, total, limit, offset } = page;

  if (items.length === 0) {
    return total > 0 ? (
      <EmptyState title="There is nothing on this page.">
        <Button asChild variant="outline" size="sm">
          <Link href={hrefWith(PATHNAME, searchParams, { offset: undefined })}>
            Go to the first page
          </Link>
        </Button>
      </EmptyState>
    ) : filtered ? (
      <EmptyState
        title="No occurrences match these filters"
        description="The owner filter matches the whole name exactly."
      >
        <Link href={PATHNAME} className="underline">
          Clear all filters
        </Link>
      </EmptyState>
    ) : (
      <EmptyState
        title="No occurrences yet"
        description="Open one from a shipment or a tracking event when something goes wrong with a delivery."
      >
        {canOpen && (
          <Link href={`${PATHNAME}/new`} className="underline">
            Open an occurrence
          </Link>
        )}
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="relative overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Occurrences, newest first</caption>
          <thead className="text-left text-muted-foreground">
            <tr className="border-b">
              {COLUMNS.map((column) => (
                <th key={column} scope="col" className="py-2 pr-4 font-medium last:pr-0">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((occurrence) => (
              <tr key={occurrence.id} className="border-b last:border-0">
                <td className="py-2 pr-4 whitespace-nowrap">
                  <Link href={`${PATHNAME}/${occurrence.id}`} className="font-medium underline">
                    <LocalDateTime value={occurrence.createdAt} />
                  </Link>
                </td>
                <td className="py-2 pr-4">{OCCURRENCE_TYPE_LABELS[occurrence.type]}</td>
                <td className="py-2 pr-4">{occurrence.cause}</td>
                <td className="py-2 pr-4">
                  <SeverityBadge severity={occurrence.severity} />
                </td>
                <td className="py-2 pr-4 font-mono text-xs whitespace-nowrap">
                  <Link
                    href={`/shipments/${occurrence.shipmentId}`}
                    className="underline"
                    aria-label={`Shipment ${occurrence.shipmentId}`}
                  >
                    {shortId(occurrence.shipmentId)}
                  </Link>
                </td>
                <td className="py-2 pr-4">{occurrence.assignee ?? '—'}</td>
                <td className="py-2">
                  <OccurrenceStatusBadge status={occurrence.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination
        total={total}
        limit={limit}
        offset={offset}
        pathname={PATHNAME}
        searchParams={searchParams}
      />
    </div>
  );
}
