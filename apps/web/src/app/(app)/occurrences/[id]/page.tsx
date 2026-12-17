import { getPermissions } from '@/lib/auth/permissions';
import { UuidSchema } from '@tms/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ErrorState } from '@/components/feedback/error-state';
import { LocalDateTime } from '@/components/local-date-time';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { DemoOperatorNotice } from '@/features/occurrences/demo-operator-notice';
import { OccurrenceActions } from '@/features/occurrences/occurrence-actions';
import { OccurrenceDetails } from '@/features/occurrences/occurrence-details';
import { DONE_MESSAGES } from '@/features/occurrences/occurrence-steps';
import { ShipmentStatusBadge } from '@/features/shipments/status';
import { callApi } from '@/lib/api/load';
import { getApiClient } from '@/lib/api/server';
import { loadDemoOperator } from '@/lib/config/env';
import type { SearchParams } from '@/lib/url-state';

export const metadata: Metadata = { title: 'Occurrence' };

export default async function OccurrencePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const id = UuidSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const { done } = await searchParams;
  const operator = loadDemoOperator();
  const canWrite = (await getPermissions()).has('occurrences:write');

  const api = getApiClient();
  const result = await callApi('occurrences.get', () => api.occurrences.get(id.data));
  if (!result.ok && result.failure.kind === 'not_found') notFound();

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <Link href="/occurrences" className="text-sm text-muted-foreground underline">
        Back to occurrences
      </Link>
      {result.ok ? (
        <>
          {done === 'opened' && (
            <p role="status" className="text-sm text-success">
              {DONE_MESSAGES.opened}
            </p>
          )}
          {canWrite && <DemoOperatorNotice operator={operator} />}
          <OccurrenceDetails
            occurrence={result.data}
            shipment={
              <Suspense fallback={<Skeleton className="h-24 w-full" />}>
                <ShipmentSummary shipmentId={result.data.shipmentId} />
              </Suspense>
            }
            actions={canWrite && <OccurrenceActions occurrence={result.data} operator={operator} />}
          />
        </>
      ) : (
        <ErrorState failure={result.failure} />
      )}
    </div>
  );
}

/** The shipment the occurrence is about. Its failure must not hide the occurrence. */
async function ShipmentSummary({ shipmentId }: { shipmentId: string }) {
  const api = getApiClient();
  const result = await callApi('shipments.get', () => api.shipments.get(shipmentId));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Shipment</CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        {result.ok ? (
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
            <Item label="Status">
              <ShipmentStatusBadge status={result.data.status} />
            </Item>
            <Item label="Carrier">
              {result.data.carrier.name} · {result.data.carrier.serviceName}
            </Item>
            <Item label="Tracking code">{result.data.trackingCode ?? 'Not dispatched'}</Item>
            <Item label="Recipient">
              {result.data.destination.recipientName}, {result.data.destination.city}/
              {result.data.destination.state}
            </Item>
            <Item label="Promised by">
              <LocalDateTime value={result.data.promisedBy} />
            </Item>
            <Item label="ID">
              <Link href={`/shipments/${shipmentId}`} className="font-mono text-xs underline">
                {shipmentId}
              </Link>
            </Item>
          </dl>
        ) : (
          <p className="text-muted-foreground">
            The shipment details could not be loaded ({result.failure.title.toLowerCase()}).{' '}
            <Link href={`/shipments/${shipmentId}`} className="underline">
              Open shipment {shipmentId}
            </Link>
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}
