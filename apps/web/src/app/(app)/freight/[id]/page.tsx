import { getPermissions } from '@/lib/auth/permissions';
import { GetQuotationQuerySchema, UuidSchema, type QuoteRanking } from '@tms/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ErrorState } from '@/components/feedback/error-state';
import { FilterLinks } from '@/components/list/filter-links';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CreateShipmentForm } from '@/features/shipments/create-shipment-form';
import { QuoteComparison } from '@/features/freight/quote-comparison';
import { RequestQuotationForm } from '@/features/freight/request-quotation-form';
import { QuotationStatusBadge } from '@/features/freight/status';
import { formatBrl, formatCep, formatInteger } from '@/lib/format';
import { callApi } from '@/lib/api/load';
import { getApiClient } from '@/lib/api/server';
import { parseListQuery, type SearchParams } from '@/lib/url-state';

export const metadata: Metadata = { title: 'Quotation' };

const RANKINGS: { label: string; value: QuoteRanking }[] = [
  { label: 'Cheapest', value: 'cheapest' },
  { label: 'Fastest', value: 'fastest' },
  { label: 'Balanced', value: 'balanced' },
];

export default async function QuotationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const id = UuidSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const query = await searchParams;
  const { rankBy } = parseListQuery(GetQuotationQuerySchema, query);

  const permissions = await getPermissions();

  const api = getApiClient();
  const result = await callApi('quotations.get', () => api.quotations.get(id.data, { rankBy }));
  if (!result.ok && result.failure.kind === 'not_found') notFound();

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <Link href="/freight" className="text-sm text-muted-foreground underline">
        Back to freight quotes
      </Link>
      {!result.ok ? (
        <ErrorState failure={result.failure} />
      ) : (
        <>
          {query.created === '1' && (
            <p role="status" className="text-sm text-success">
              Quotation requested.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">Quotation</h1>
            <QuotationStatusBadge status={result.data.status} />
          </div>
          <p className="text-sm text-muted-foreground">
            CEP {formatCep(result.data.request.destinationCep)} ·{' '}
            {formatInteger(result.data.request.weightGrams)} g · {result.data.request.lengthMm} ×{' '}
            {result.data.request.widthMm} × {result.data.request.heightMm} mm · declared{' '}
            {formatBrl(result.data.request.declaredValueCents)} ·{' '}
            <Link href={`/orders/${result.data.orderId}`} className="underline">
              View order
            </Link>
          </p>
          {(result.data.status === 'expired' || result.data.status === 'no_quote') &&
            permissions.has('freight:write') && (
              <RequestQuotationForm orderId={result.data.orderId} label="Request a new quotation" />
            )}
          {result.data.status === 'selected' && (
            <div className="flex flex-wrap items-start gap-4">
              {permissions.has('shipments:write') && (
                <CreateShipmentForm quotationId={result.data.id} />
              )}
              <Link
                href={`/shipments?orderId=${result.data.orderId}`}
                className="text-sm underline"
              >
                Shipments of this order
              </Link>
            </div>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Quotes</CardTitle>
              <FilterLinks
                label="Rank quotes by"
                param="rankBy"
                pathname={`/freight/${result.data.id}`}
                // Without `created`, so changing the ranking does not repeat the message.
                searchParams={{}}
                current={rankBy}
                options={RANKINGS}
              />
              <p className="text-xs text-muted-foreground">
                Balanced weighs price and lead time equally.
              </p>
            </CardHeader>
            <CardContent>
              <Quotes quotation={result.data} canSelect={permissions.has('freight:write')} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

/** Quotes carry only the carrier id. Without the names the comparison still works. */
async function Quotes({
  quotation,
  canSelect,
}: {
  quotation: React.ComponentProps<typeof QuoteComparison>['quotation'];
  canSelect: boolean;
}) {
  const api = getApiClient();
  // One request for all names, within the API's page limit: the rate limit is shared.
  const carriers = await callApi('carriers.list', () => api.carriers.list({ limit: 100 }));
  const names = carriers.ok
    ? Object.fromEntries(
        carriers.data.items.map((carrier) => [carrier.id, carrier.tradeName ?? carrier.legalName]),
      )
    : {};

  return (
    <QuoteComparison
      quotation={quotation}
      carrierNames={names}
      now={new Date().toISOString()}
      canSelect={canSelect}
    />
  );
}
