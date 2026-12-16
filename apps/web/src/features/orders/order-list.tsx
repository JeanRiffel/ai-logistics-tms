import type { ListOrdersResponse } from '@tms/shared';
import Link from 'next/link';
import { EmptyState } from '@/components/feedback/empty-state';
import { Pagination } from '@/components/list/pagination';
import { LocalDateTime } from '@/components/local-date-time';
import { Button } from '@/components/ui/button';
import { formatBrl } from '@/lib/format';
import { hrefWith, type SearchParams } from '@/lib/url-state';
import { OrderStatusBadge } from './status';

const PATHNAME = '/orders';
const COLUMNS = [
  'Reference',
  'Recipient',
  'Destination',
  'Declared value',
  'Status',
  'Received',
] as const;

export function OrderList({
  page,
  searchParams,
}: {
  page: ListOrdersResponse;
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
      <EmptyState title="No orders found" description="Create an order, or change the filter." />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="relative overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Orders, newest first</caption>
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
            {items.map((order) => (
              <tr key={order.id} className="border-b last:border-0">
                <td className="py-2 pr-4">
                  <Link href={`/orders/${order.id}`} className="font-medium underline">
                    {order.externalReference}
                  </Link>
                  <span className="block text-xs text-muted-foreground">{order.source}</span>
                </td>
                <td className="py-2 pr-4">{order.recipient.name}</td>
                <td className="py-2 pr-4">
                  {order.deliveryAddress.city}/{order.deliveryAddress.state}
                </td>
                <td className="py-2 pr-4 whitespace-nowrap tabular-nums">
                  {formatBrl(order.declaredValueCents)}
                </td>
                <td className="py-2 pr-4 whitespace-nowrap">
                  <OrderStatusBadge status={order.status} />
                </td>
                <td className="py-2 whitespace-nowrap">
                  <LocalDateTime value={order.receivedAt} />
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
