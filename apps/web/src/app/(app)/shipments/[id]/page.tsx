import { getPermissions } from '@/lib/auth/permissions';
import { UuidSchema } from '@tms/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ErrorState } from '@/components/feedback/error-state';
import { CancelShipmentButton } from '@/features/shipments/cancel-shipment-button';
import { DispatchShipmentForm } from '@/features/shipments/dispatch-shipment-form';
import { ShipmentDetails } from '@/features/shipments/shipment-details';
import { callApi } from '@/lib/api/load';
import { getApiClient } from '@/lib/api/server';
import type { SearchParams } from '@/lib/url-state';

export const metadata: Metadata = { title: 'Shipment' };

export default async function ShipmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const id = UuidSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const { created, dispatched, cancelled } = await searchParams;

  const permissions = await getPermissions();
  const canWrite = permissions.has('shipments:write');

  const api = getApiClient();
  const result = await callApi('shipments.get', () => api.shipments.get(id.data));
  if (!result.ok && result.failure.kind === 'not_found') notFound();

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <Link href="/shipments" className="text-sm text-muted-foreground underline">
        Back to shipments
      </Link>
      {result.ok ? (
        <>
          {created === '1' && (
            <p role="status" className="text-sm text-success">
              Shipment created.
            </p>
          )}
          {cancelled === '1' && result.data.status === 'cancelled' && (
            <p role="status" className="text-sm text-success">
              Shipment cancelled.
            </p>
          )}
          {dispatched === '1' && result.data.status !== 'created' && (
            <p role="status" className="text-sm text-success">
              Dispatch recorded.
            </p>
          )}
          <ShipmentDetails
            shipment={result.data}
            canReport={permissions.has('occurrences:write')}
            actions={
              canWrite && (
                <div className="flex flex-col items-start gap-4">
                  {result.data.status === 'created' && (
                    <DispatchShipmentForm shipmentId={result.data.id} />
                  )}
                  <CancelShipmentButton shipment={result.data} />
                </div>
              )
            }
          />
        </>
      ) : (
        <ErrorState failure={result.failure} />
      )}
    </div>
  );
}
