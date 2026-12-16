import type { ListQuotationsResponse, Quotation } from '@tms/shared';
import Link from 'next/link';
import { EmptyState } from '@/components/feedback/empty-state';
import { Pagination } from '@/components/list/pagination';
import { LocalDateTime } from '@/components/local-date-time';
import { Button } from '@/components/ui/button';
import { formatBrl, formatCep, formatInteger } from '@/lib/format';
import { hrefWith, type SearchParams } from '@/lib/url-state';
import { QuotationStatusBadge } from './status';

const PATHNAME = '/freight';
const COLUMNS = ['Requested', 'Destination', 'Weight', 'Price', 'Status', 'Order'];

/** The selected price, or else the lowest one offered. The list comes ranked by `cheapest`. */
function priceSummary({ quotes, selectedQuoteId }: Quotation): string {
  const selected = quotes.find((quote) => quote.id === selectedQuoteId);
  const shown = selected ?? quotes.find((quote) => quote.rank === 1);
  // Failed quotes have no price and no rank.
  if (!shown || shown.priceCents === null) return '—';
  return `${selected ? '' : 'from '}${formatBrl(shown.priceCents)}`;
}

export function QuotationList({
  page,
  searchParams,
}: {
  page: ListQuotationsResponse;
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
        title="No quotations found"
        description="Request one from an order that is ready to ship, or change the filter."
      >
        <Link href="/orders?status=ready_to_ship" className="underline">
          Orders ready to ship
        </Link>
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="relative overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Quotations, newest first</caption>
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
            {items.map((quotation) => (
              <tr key={quotation.id} className="border-b last:border-0">
                <td className="py-2 pr-4 whitespace-nowrap">
                  <Link href={`${PATHNAME}/${quotation.id}`} className="font-medium underline">
                    <LocalDateTime value={quotation.createdAt} />
                  </Link>
                </td>
                <td className="py-2 pr-4 whitespace-nowrap">
                  CEP {formatCep(quotation.request.destinationCep)}
                </td>
                <td className="py-2 pr-4 whitespace-nowrap tabular-nums">
                  {formatInteger(quotation.request.weightGrams)} g
                </td>
                <td className="py-2 pr-4 whitespace-nowrap tabular-nums">
                  {priceSummary(quotation)}
                </td>
                <td className="py-2 pr-4 whitespace-nowrap">
                  <QuotationStatusBadge status={quotation.status} />
                </td>
                <td className="py-2">
                  <Link href={`/orders/${quotation.orderId}`} className="underline">
                    View order
                  </Link>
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
