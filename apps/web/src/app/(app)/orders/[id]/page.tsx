import { getPermissions } from '@/lib/auth/permissions';
import { UuidSchema } from '@tms/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ErrorState } from '@/components/feedback/error-state';
import { RequestQuotationForm } from '@/features/freight/request-quotation-form';
import { CancelOrderButton } from '@/features/orders/cancel-order-button';
import { OrderDetails } from '@/features/orders/order-details';
import { callApi } from '@/lib/api/load';
import { getApiClient } from '@/lib/api/server';
import type { SearchParams } from '@/lib/url-state';

export const metadata: Metadata = { title: 'Order' };

export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const id = UuidSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const { created, cancelled } = await searchParams;

  const permissions = await getPermissions();

  const api = getApiClient();
  const result = await callApi('orders.get', () => api.orders.get(id.data));
  if (!result.ok && result.failure.kind === 'not_found') notFound();

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <Link href="/orders" className="text-sm text-muted-foreground underline">
        Back to orders
      </Link>
      {result.ok ? (
        <>
          {created === '1' && (
            <p role="status" className="text-sm text-success">
              Order created.
            </p>
          )}
          {cancelled === '1' && result.data.status === 'cancelled' && (
            <p role="status" className="text-sm text-success">
              Order cancelled.
            </p>
          )}
          <OrderDetails
            order={result.data}
            actions={
              <div className="flex flex-wrap items-start gap-4">
                {result.data.status === 'ready_to_ship' && permissions.has('freight:write') && (
                  <RequestQuotationForm orderId={result.data.id} label="Request quotation" />
                )}
                <Link href={`/freight?orderId=${result.data.id}`} className="text-sm underline">
                  Quotations of this order
                </Link>
                <Link href={`/shipments?orderId=${result.data.id}`} className="text-sm underline">
                  Shipments of this order
                </Link>
                {permissions.has('orders:write') && <CancelOrderButton order={result.data} />}
              </div>
            }
          />
        </>
      ) : (
        <ErrorState failure={result.failure} />
      )}
    </div>
  );
}
