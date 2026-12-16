import type { ListCarriersResponse } from '@tms/shared';
import Link from 'next/link';
import { EmptyState } from '@/components/feedback/empty-state';
import { Pagination } from '@/components/list/pagination';
import { Button } from '@/components/ui/button';
import { formatCnpj } from '@/lib/format';
import { hrefWith, type SearchParams } from '@/lib/url-state';
import { CarrierStatusBadge } from './status';

const PATHNAME = '/carriers';

export function CarrierList({
  page,
  searchParams,
}: {
  page: ListCarriersResponse;
  searchParams: SearchParams;
}) {
  const { items, total, limit, offset } = page;

  if (items.length === 0) {
    // A page past the end (e.g. an old link) is not an empty list.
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
        title="No carriers found"
        description="Register a carrier, or change the filter."
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="relative overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Carriers</caption>
          <thead className="text-left text-muted-foreground">
            <tr className="border-b">
              <th scope="col" className="py-2 pr-4 font-medium">
                Name
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                CNPJ
              </th>
              <th scope="col" className="py-2 font-medium">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((carrier) => (
              <tr key={carrier.id} className="border-b last:border-0">
                <td className="py-2 pr-4">
                  <Link
                    href={`${PATHNAME}/${carrier.id}`}
                    className="font-medium underline underline-offset-4"
                  >
                    {carrier.legalName}
                  </Link>
                  {carrier.tradeName && (
                    <span className="block text-xs text-muted-foreground">{carrier.tradeName}</span>
                  )}
                </td>
                <td className="py-2 pr-4 whitespace-nowrap tabular-nums">
                  {formatCnpj(carrier.cnpj)}
                </td>
                <td className="py-2">
                  <CarrierStatusBadge active={carrier.active} />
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
