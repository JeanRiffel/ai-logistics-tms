import type { ListShipmentsResponse } from '@tms/shared';
import Link from 'next/link';
import { EmptyState } from '@/components/feedback/empty-state';
import { Pagination } from '@/components/list/pagination';
import { LocalDateTime } from '@/components/local-date-time';
import { Button } from '@/components/ui/button';
import { formatBrl } from '@/lib/format';
import { hrefWith, type SearchParams } from '@/lib/url-state';
import { ShipmentStatusBadge } from './status';

const PATHNAME = '/shipments';
const COLUMNS = ['Created', 'Recipient', 'Carrier', 'Price', 'Promised by', 'Tracking', 'Status'];

export function ShipmentList({
  page,
  searchParams,
}: {
  page: ListShipmentsResponse;
  searchParams: SearchParams;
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
    ) : (
      <EmptyState
        title="No shipments found"
        description="Create one from a quotation with a selected quote, or change the filter."
      >
        <Link href="/freight?status=selected" className="underline">
          Quotations with a selected quote
        </Link>
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="relative overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Shipments, newest first</caption>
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
            {items.map((shipment) => (
              <tr key={shipment.id} className="border-b last:border-0">
                <td className="py-2 pr-4 whitespace-nowrap">
                  <Link href={`${PATHNAME}/${shipment.id}`} className="font-medium underline">
                    <LocalDateTime value={shipment.createdAt} />
                  </Link>
                </td>
                <td className="py-2 pr-4">{shipment.destination.recipientName}</td>
                <td className="py-2 pr-4">
                  {shipment.carrier.name}
                  <span className="block text-xs text-muted-foreground">
                    {shipment.carrier.serviceName}
                  </span>
                </td>
                <td className="py-2 pr-4 whitespace-nowrap tabular-nums">
                  {formatBrl(shipment.agreedPriceCents)}
                </td>
                <td className="py-2 pr-4 whitespace-nowrap">
                  <LocalDateTime value={shipment.promisedBy} />
                </td>
                <td className="py-2 pr-4 whitespace-nowrap">{shipment.trackingCode ?? '—'}</td>
                <td className="py-2">
                  <ShipmentStatusBadge status={shipment.status} />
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
