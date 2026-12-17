import { getPermissions } from '@/lib/auth/permissions';
import { UuidSchema } from '@tms/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ErrorState } from '@/components/feedback/error-state';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CarrierActiveForm } from '@/features/carriers/carrier-active-form';
import { CarrierDetails } from '@/features/carriers/carrier-details';
import { EditCarrierForm } from '@/features/carriers/edit-carrier-form';
import { callApi } from '@/lib/api/load';
import { getApiClient } from '@/lib/api/server';

export const metadata: Metadata = { title: 'Carrier' };

export default async function CarrierPage({ params }: { params: Promise<{ id: string }> }) {
  const id = UuidSchema.safeParse((await params).id);
  if (!id.success) notFound();

  const canWrite = (await getPermissions()).has('carriers:write');

  const api = getApiClient();
  const result = await callApi('carriers.get', () => api.carriers.get(id.data));
  if (!result.ok && result.failure.kind === 'not_found') notFound();

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <Link href="/carriers" className="text-sm text-muted-foreground underline">
        Back to carriers
      </Link>
      {result.ok ? (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
          <div className={canWrite ? 'lg:col-span-2' : 'lg:col-span-3'}>
            <CarrierDetails carrier={result.data} />
          </div>
          {canWrite && (
            <div className="flex flex-col gap-4">
              <Card>
                <CardHeader>
                  <CardTitle>Edit</CardTitle>
                </CardHeader>
                <CardContent>
                  <EditCarrierForm carrier={result.data} />
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>Status</CardTitle>
                </CardHeader>
                <CardContent>
                  <CarrierActiveForm carrier={result.data} />
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      ) : (
        <ErrorState failure={result.failure} />
      )}
    </div>
  );
}
