import {
  OCCURRENCE_SEVERITIES,
  OCCURRENCE_STATUSES,
  OCCURRENCE_TYPES,
  type Occurrence,
  type OccurrenceAction,
} from '@tms/shared';
import { Badge } from '@/components/ui/badge';

type Status = Occurrence['status'];
type Severity = Occurrence['severity'];

export const OCCURRENCE_STATUS_LABELS: Record<Status, string> = {
  open: 'Open',
  in_progress: 'In progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

export const OCCURRENCE_TYPE_LABELS: Record<Occurrence['type'], string> = {
  delay: 'Delay',
  failed_delivery_attempt: 'Failed delivery attempt',
  damage: 'Damage',
  loss: 'Loss',
  return: 'Return',
  address_problem: 'Address problem',
  other: 'Other',
};

export const OCCURRENCE_SEVERITY_LABELS: Record<Severity, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  critical: 'Critical',
};

export const OCCURRENCE_SOURCE_LABELS: Record<Occurrence['source'], string> = {
  manual: 'Opened manually',
  tracking_event: 'Raised from a tracking event',
};

export const RESOLUTION_OUTCOME_LABELS: Record<
  NonNullable<Occurrence['resolution']>['outcome'],
  string
> = {
  delivered: 'Delivered',
  returned: 'Returned',
  compensated: 'Compensated',
  other: 'Other',
};

export const CLOSE_REASON_LABELS: Record<NonNullable<Occurrence['closeReason']>, string> = {
  resolved: 'Resolution confirmed',
  false_positive: 'False positive',
};

export const ACTION_KIND_LABELS: Record<OccurrenceAction['kind'], string> = {
  opened: 'Opened',
  assigned: 'Assigned',
  note: 'Note',
  resolved: 'Resolved',
  closed: 'Closed',
  reopened: 'Reopened',
};

const all = { label: 'All', value: undefined };

export const OCCURRENCE_STATUS_FILTERS = [
  all,
  ...OCCURRENCE_STATUSES.map((value) => ({ label: OCCURRENCE_STATUS_LABELS[value], value })),
];
export const OCCURRENCE_TYPE_FILTERS = [
  all,
  ...OCCURRENCE_TYPES.map((value) => ({ label: OCCURRENCE_TYPE_LABELS[value], value })),
];
export const OCCURRENCE_SEVERITY_FILTERS = [
  all,
  ...OCCURRENCE_SEVERITIES.map((value) => ({ label: OCCURRENCE_SEVERITY_LABELS[value], value })),
];

export function OccurrenceStatusBadge({ status }: { status: Status }) {
  return (
    <Badge
      variant={
        status === 'open'
          ? 'default'
          : status === 'in_progress'
            ? 'secondary'
            : status === 'resolved'
              ? 'outline'
              : 'ghost'
      }
      className={status === 'closed' ? 'border-border text-muted-foreground' : undefined}
    >
      {OCCURRENCE_STATUS_LABELS[status]}
    </Badge>
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <Badge
      variant={
        severity === 'critical' || severity === 'high'
          ? 'destructive'
          : severity === 'medium'
            ? 'secondary'
            : 'outline'
      }
    >
      {OCCURRENCE_SEVERITY_LABELS[severity]}
    </Badge>
  );
}
