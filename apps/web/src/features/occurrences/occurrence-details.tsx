import type { Occurrence } from '@tms/shared';
import Link from 'next/link';
import { LocalDateTime } from '@/components/local-date-time';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  ACTION_KIND_LABELS,
  CLOSE_REASON_LABELS,
  OCCURRENCE_SOURCE_LABELS,
  OCCURRENCE_STATUS_LABELS,
  OCCURRENCE_TYPE_LABELS,
  OccurrenceStatusBadge,
  RESOLUTION_OUTCOME_LABELS,
  SeverityBadge,
} from './status';

/** Where the occurrence stands, when nothing else on the page says it. */
const NEXT_STEP: Record<Occurrence['status'], string> = {
  open: 'Nobody owns it yet. Assign an owner to start the work, or resolve it directly.',
  in_progress: 'Being handled. Add notes as the investigation goes, then resolve it.',
  resolved: 'Resolved. Confirm the resolution to close it.',
  closed: 'Closed. Reopen it if the problem came back.',
};

/**
 * One occurrence with its read-only handling history, oldest first. Links reach the shipment and,
 * when the occurrence was raised from one, the tracking event that is its evidence.
 */
export function OccurrenceDetails({
  occurrence,
  shipment,
  actions,
}: {
  occurrence: Occurrence;
  /** What is known about the shipment, provided by the page (another module). */
  shipment?: React.ReactNode;
  /** The handling steps, provided by the page. */
  actions?: React.ReactNode;
}) {
  const trackingHref = `/shipments/${occurrence.shipmentId}/tracking`;
  // The API returns the history oldest first; sorting again keeps that order if it ever changes.
  const history = [...occurrence.actions].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">
          {OCCURRENCE_TYPE_LABELS[occurrence.type]}: {occurrence.cause}
        </h1>
        <OccurrenceStatusBadge status={occurrence.status} />
        <SeverityBadge severity={occurrence.severity} />
      </div>
      <p className="text-sm text-muted-foreground">{NEXT_STEP[occurrence.status]}</p>
      <p className="text-sm">
        <Link href={`/shipments/${occurrence.shipmentId}`} className="underline">
          View shipment
        </Link>{' '}
        ·{' '}
        <Link href={trackingHref} className="underline">
          Tracking timeline
        </Link>{' '}
        ·{' '}
        <Link href={`/occurrences?shipmentId=${occurrence.shipmentId}`} className="underline">
          All occurrences of this shipment
        </Link>
      </p>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        <Section title="Problem">
          <Field label="Type">{OCCURRENCE_TYPE_LABELS[occurrence.type]}</Field>
          <Field label="Severity">
            <SeverityBadge severity={occurrence.severity} />
          </Field>
          <Field label="Cause">{occurrence.cause}</Field>
          <Field label="Source">{OCCURRENCE_SOURCE_LABELS[occurrence.source]}</Field>
          {occurrence.trackingEventId && (
            <Field label="Evidence">
              <Link
                href={`${trackingHref}#event-${occurrence.trackingEventId}`}
                className="underline"
              >
                Tracking event
              </Link>
            </Field>
          )}
        </Section>

        <Section title="Handling">
          <Field label="Status">{OCCURRENCE_STATUS_LABELS[occurrence.status]}</Field>
          <Field label="Owner">{occurrence.assignee ?? 'Not assigned'}</Field>
          <Field label="Opened">
            <LocalDateTime value={occurrence.createdAt} />
          </Field>
          <Field label="Last update">
            <LocalDateTime value={occurrence.updatedAt} />
          </Field>
        </Section>

        <Section title="Resolution">
          {occurrence.resolution ? (
            <>
              <Field label="Outcome">
                {RESOLUTION_OUTCOME_LABELS[occurrence.resolution.outcome]}
              </Field>
              <Field label="Summary">{occurrence.resolution.summary}</Field>
            </>
          ) : (
            <Field label="Outcome">Not resolved</Field>
          )}
          <Field label="Resolved">
            {occurrence.resolvedAt ? <LocalDateTime value={occurrence.resolvedAt} /> : '—'}
          </Field>
          <Field label="Closed">
            {occurrence.closedAt ? <LocalDateTime value={occurrence.closedAt} /> : '—'}
          </Field>
          {occurrence.closeReason && (
            <Field label="Close reason">{CLOSE_REASON_LABELS[occurrence.closeReason]}</Field>
          )}
        </Section>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Description</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm whitespace-pre-wrap">{occurrence.description}</p>
        </CardContent>
      </Card>

      {shipment}

      {actions && (
        <Card>
          <CardHeader>
            <CardTitle>Handle</CardTitle>
          </CardHeader>
          <CardContent>{actions}</CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>History</CardTitle>
        </CardHeader>
        <CardContent>
          <ol aria-label="Handling history, oldest first" className="flex flex-col gap-3">
            {history.map((entry) => (
              <li key={entry.id} className="rounded-lg border p-3 text-sm">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="font-medium">{ACTION_KIND_LABELS[entry.kind]}</span>
                  <span className="text-muted-foreground">
                    by {entry.actor}
                    {!entry.verified && ' (unverified)'} · <LocalDateTime value={entry.createdAt} />
                  </span>
                  {entry.fromStatus !== entry.toStatus && (
                    <span className="text-muted-foreground">
                      · {entry.fromStatus ? `${OCCURRENCE_STATUS_LABELS[entry.fromStatus]} → ` : ''}
                      {OCCURRENCE_STATUS_LABELS[entry.toStatus]}
                    </span>
                  )}
                </div>
                {entry.note && <p className="mt-2 whitespace-pre-wrap">{entry.note}</p>}
              </li>
            ))}
          </ol>
          <p className="mt-3 text-xs text-muted-foreground">
            The history is append-only: entries are never edited or removed. Each entry names the
            signed-in user who acted. Entries marked unverified were recorded before sign-in
            existed, when the actor was declared by the client.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="space-y-2 text-sm">{children}</dl>
      </CardContent>
    </Card>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right break-words">{children}</dd>
    </div>
  );
}
