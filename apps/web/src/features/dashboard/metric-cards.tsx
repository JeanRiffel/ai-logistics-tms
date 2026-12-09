import { OCCURRENCE_SEVERITIES } from '@tms/shared';
import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { ErrorState } from '@/components/feedback/error-state';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { OCCURRENCE_SEVERITY_LABELS } from '@/features/occurrences/status';
import { ORDER_STATUS_LABELS } from '@/features/orders/status';
import { SHIPMENT_STATUS_LABELS } from '@/features/shipments/status';
import type { ApiFailure } from '@/lib/api/public-error';
import { formatInteger } from '@/lib/format';
import {
  ACTIVE_SHIPMENT_STATUSES,
  UNRESOLVED_OCCURRENCE_STATUSES,
  WAITING_ORDER_STATUSES,
  sum,
  type Counts,
  type OccurrenceCountKey,
} from './metrics';

/** What each metric counts, shown under its title. Kept in step with the specification. */
export const METRIC_DEFINITIONS = {
  orders: {
    title: 'Orders waiting for action',
    description: 'Orders with missing data or ready to ship, now.',
    empty: 'No order is waiting: every order has shipped or was cancelled.',
  },
  shipments: {
    title: 'Active shipments',
    description: 'Shipments not yet delivered, returned, lost or cancelled, now.',
    empty: 'No shipment is under way.',
  },
  occurrences: {
    title: 'Unresolved occurrences',
    description: 'Occurrences open or in progress, by severity, now.',
    empty: 'No occurrence is waiting for a resolution.',
  },
} as const;

export type MetricKey = keyof typeof METRIC_DEFINITIONS;

function MetricCard({
  metric,
  icon: Icon,
  total,
  children,
}: {
  metric: MetricKey;
  icon: LucideIcon;
  total?: number | undefined;
  children: React.ReactNode;
}) {
  const { title, description, empty } = METRIC_DEFINITIONS[metric];
  return (
    <Card className="gap-4">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base">{title}</CardTitle>
          <Icon className="size-4 text-muted-foreground" aria-hidden />
        </div>
        <CardDescription>{description}</CardDescription>
        {total !== undefined && (
          <p className="text-3xl font-semibold tabular-nums" aria-label={`${title}: ${total}`}>
            {formatInteger(total)}
          </p>
        )}
      </CardHeader>
      <CardContent>
        {total === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : children}
      </CardContent>
    </Card>
  );
}

/** One line of a breakdown, linking to the list filtered the same way. */
function Row({ label, count, href }: { label: string; count: number; href: string }) {
  return (
    <li>
      <Link
        href={href}
        className="flex items-center justify-between gap-4 rounded-md px-2 py-1.5 text-sm hover:bg-accent"
      >
        <span>{label}</span>
        <span className="font-medium tabular-nums">{formatInteger(count)}</span>
      </Link>
    </li>
  );
}

export function WaitingOrdersCard({
  counts,
  icon,
}: {
  counts: Counts<(typeof WAITING_ORDER_STATUSES)[number]>;
  icon: LucideIcon;
}) {
  return (
    <MetricCard metric="orders" icon={icon} total={sum(counts)}>
      <ul aria-label="Orders by status" className="flex flex-col">
        {WAITING_ORDER_STATUSES.map((status) => (
          <Row
            key={status}
            label={ORDER_STATUS_LABELS[status]}
            count={counts[status]}
            href={`/orders?status=${status}`}
          />
        ))}
      </ul>
    </MetricCard>
  );
}

export function ActiveShipmentsCard({
  counts,
  icon,
}: {
  counts: Counts<(typeof ACTIVE_SHIPMENT_STATUSES)[number]>;
  icon: LucideIcon;
}) {
  return (
    <MetricCard metric="shipments" icon={icon} total={sum(counts)}>
      <ul aria-label="Active shipments by status" className="flex flex-col">
        {ACTIVE_SHIPMENT_STATUSES.map((status) => (
          <Row
            key={status}
            label={SHIPMENT_STATUS_LABELS[status]}
            count={counts[status]}
            href={`/shipments?status=${status}`}
          />
        ))}
      </ul>
    </MetricCard>
  );
}

const STATUS_COLUMNS: Record<(typeof UNRESOLVED_OCCURRENCE_STATUSES)[number], string> = {
  open: 'Open',
  in_progress: 'In progress',
};

export function UnresolvedOccurrencesCard({
  counts,
  icon,
}: {
  counts: Counts<OccurrenceCountKey>;
  icon: LucideIcon;
}) {
  // Most severe first: what needs attention leads.
  const severities = [...OCCURRENCE_SEVERITIES].reverse();

  return (
    <MetricCard metric="occurrences" icon={icon} total={sum(counts)}>
      <table className="w-full text-sm">
        <caption className="sr-only">Unresolved occurrences by severity and status</caption>
        <thead className="text-muted-foreground">
          <tr>
            <th scope="col" className="py-1 pr-2 text-left font-medium">
              Severity
            </th>
            {UNRESOLVED_OCCURRENCE_STATUSES.map((status) => (
              <th key={status} scope="col" className="px-2 py-1 text-right font-medium">
                {STATUS_COLUMNS[status]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {severities.map((severity) => (
            <tr key={severity} className="border-t">
              <th scope="row" className="py-1.5 pr-2 text-left font-normal">
                {OCCURRENCE_SEVERITY_LABELS[severity]}
              </th>
              {UNRESOLVED_OCCURRENCE_STATUSES.map((status) => {
                const count = counts[`${status}.${severity}`];
                return (
                  <td key={status} className="px-2 py-1.5 text-right tabular-nums">
                    <Link
                      href={`/occurrences?status=${status}&severity=${severity}`}
                      className="font-medium underline-offset-4 hover:underline"
                      aria-label={`${formatInteger(count)} ${STATUS_COLUMNS[status].toLowerCase()} ${OCCURRENCE_SEVERITY_LABELS[severity].toLowerCase()}-severity occurrences`}
                    >
                      {formatInteger(count)}
                    </Link>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </MetricCard>
  );
}

/** A metric that could not be read. The others on the page are unaffected. */
export function MetricErrorCard({
  metric,
  icon,
  failure,
}: {
  metric: MetricKey;
  icon: LucideIcon;
  failure: ApiFailure;
}) {
  return (
    <MetricCard metric={metric} icon={icon}>
      <ErrorState failure={failure} />
    </MetricCard>
  );
}

export function MetricSkeleton({ metric, icon }: { metric: MetricKey; icon: LucideIcon }) {
  return (
    <MetricCard metric={metric} icon={icon}>
      <div
        role="status"
        aria-label={`Loading ${METRIC_DEFINITIONS[metric].title.toLowerCase()}`}
        className="space-y-2"
      >
        <Skeleton className="h-8 w-16" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-full" />
      </div>
    </MetricCard>
  );
}
