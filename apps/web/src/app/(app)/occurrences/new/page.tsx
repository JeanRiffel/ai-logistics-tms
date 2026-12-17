import { NotAllowed } from '@/components/feedback/not-allowed';
import { getPermissions } from '@/lib/auth/permissions';
import { UuidSchema } from '@tms/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import { DemoOperatorNotice } from '@/features/occurrences/demo-operator-notice';
import { OpenOccurrenceForm } from '@/features/occurrences/open-occurrence-form';
import { loadDemoOperator } from '@/lib/config/env';
import type { SearchParams } from '@/lib/url-state';

export const metadata: Metadata = { title: 'Open occurrence' };

/** First value of a parameter when it is a UUID; anything else is ignored. */
function uuidParam(value: string | string[] | undefined): string | undefined {
  const parsed = UuidSchema.safeParse(Array.isArray(value) ? value[0] : value);
  return parsed.success ? parsed.data : undefined;
}

export default async function NewOccurrencePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const canWrite = (await getPermissions()).has('occurrences:write');
  const shipmentId = uuidParam(params.shipmentId);
  const trackingEventId = uuidParam(params.trackingEventId);
  const back = shipmentId
    ? { href: `/shipments/${shipmentId}`, label: 'Back to the shipment' }
    : { href: '/occurrences', label: 'Back to occurrences' };

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <Link href={back.href} className="text-sm text-muted-foreground underline">
        {back.label}
      </Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Open occurrence</h1>
        <p className="text-sm text-muted-foreground">
          {trackingEventId
            ? 'Record a problem shown by a tracking event; the event is kept as evidence.'
            : 'Record a delivery problem so it can be assigned, investigated and resolved.'}{' '}
          Opening an occurrence does not change the shipment.
        </p>
      </div>
      {canWrite ? (
        <>
          <DemoOperatorNotice operator={loadDemoOperator()} />
          <Card>
            <CardContent>
              <OpenOccurrenceForm shipmentId={shipmentId} trackingEventId={trackingEventId} />
            </CardContent>
          </Card>
        </>
      ) : (
        <NotAllowed />
      )}
    </div>
  );
}
