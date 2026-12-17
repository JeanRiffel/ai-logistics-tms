import { getPermissions } from '@/lib/auth/permissions';
import { UuidSchema } from '@tms/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ErrorState } from '@/components/feedback/error-state';
import { TrackingTimelineView } from '@/features/tracking/tracking-timeline';
import { callApi } from '@/lib/api/load';
import { getApiClient } from '@/lib/api/server';

export const metadata: Metadata = { title: 'Tracking timeline' };

export default async function TrackingPage({ params }: { params: Promise<{ id: string }> }) {
  const id = UuidSchema.safeParse((await params).id);
  if (!id.success) notFound();

  const canReport = (await getPermissions()).has('occurrences:write');

  const api = getApiClient();
  const result = await callApi('tracking.timeline', () => api.tracking.timeline(id.data));
  if (!result.ok && result.failure.kind === 'not_found') notFound();

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <Link href={`/shipments/${id.data}`} className="text-sm text-muted-foreground underline">
        Back to the shipment
      </Link>
      {result.ok ? (
        <TrackingTimelineView
          timeline={result.data}
          eventAction={
            canReport
              ? (event) => (
                  <Link
                    href={`/occurrences/new?shipmentId=${id.data}&trackingEventId=${event.id}`}
                    className="underline"
                  >
                    Report an occurrence from this event
                  </Link>
                )
              : undefined
          }
        />
      ) : (
        <ErrorState failure={result.failure} />
      )}
    </div>
  );
}
