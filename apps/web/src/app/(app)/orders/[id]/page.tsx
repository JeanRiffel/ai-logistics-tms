import { UuidSchema } from '@tms/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ErrorState } from '@/components/feedback/error-state';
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
  const { created } = await searchParams;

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
          <OrderDetails order={result.data} />
        </>
      ) : (
        <ErrorState failure={result.failure} />
      )}
    </div>
  );
}
