import type { TrackingTimeline } from '@tms/shared';
import { EmptyState } from '@/components/feedback/empty-state';
import { LocalDateTime } from '@/components/local-date-time';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ShipmentStatusBadge } from '@/features/shipments/status';
import { NormalizedStatusBadge } from './status';

/**
 * What the carriers reported about a shipment, oldest first, as the API returns it. The shipment
 * status is the one Shipments holds: an event is a report, and the API does not say which events
 * changed the status, so none is shown as having changed it.
 */
export function TrackingTimelineView({ timeline }: { timeline: TrackingTimeline }) {
  const { events } = timeline;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Tracking timeline</h1>
        <ShipmentStatusBadge status={timeline.shipmentStatus} />
      </div>
      <p className="text-sm text-muted-foreground">
        Tracking code:{' '}
        <span className="font-medium text-foreground">{timeline.trackingCode ?? 'none yet'}</span>.
        The badge above is the shipment status. The events below are what carriers reported, oldest
        first; a report does not always change that status.
      </p>

      <Card>
        <CardHeader>
          <CardTitle>Carrier events</CardTitle>
        </CardHeader>
        <CardContent>
          {events.length === 0 ? (
            <EmptyState
              title="No events reported yet"
              description={
                timeline.trackingCode === null
                  ? 'The shipment has no tracking code because it was not dispatched, so carriers cannot report on it.'
                  : 'No carrier has reported on this tracking code.'
              }
            />
          ) : (
            <ol aria-label="Carrier events, oldest first" className="flex flex-col gap-4">
              {events.map((event) => (
                <li key={event.id} className="rounded-lg border p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{event.carrierStatus}</span>
                    <NormalizedStatusBadge status={event.normalizedStatus} />
                  </div>
                  <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                    <Item label="Occurred (carrier time)">
                      <LocalDateTime value={event.occurredAt} />
                    </Item>
                    <Item label="Recorded here">
                      <LocalDateTime value={event.recordedAt} />
                    </Item>
                    <Item label="Location">{event.location ?? 'Not informed'}</Item>
                    <Item label="Source">{event.source}</Item>
                  </dl>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="text-muted-foreground">{label}:</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}
