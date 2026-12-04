import { QUOTATION_STATUSES, type Quotation } from '@tms/shared';
import { Badge } from '@/components/ui/badge';

export const QUOTATION_STATUS_LABELS: Record<Quotation['status'], string> = {
  requested: 'Requested',
  quoted: 'Quoted',
  selected: 'Quote selected',
  no_quote: 'No quote',
  expired: 'Expired',
};

/** `requested` is left out: the API asks the carriers during creation and never stores it. */
export const QUOTATION_STATUS_FILTERS = [
  { label: 'All', value: undefined },
  ...QUOTATION_STATUSES.filter((status) => status !== 'requested').map((status) => ({
    label: QUOTATION_STATUS_LABELS[status],
    value: status,
  })),
];

export function QuotationStatusBadge({ status }: { status: Quotation['status'] }) {
  return (
    <Badge
      variant={
        status === 'quoted'
          ? 'default'
          : status === 'selected' || status === 'requested'
            ? 'secondary'
            : 'outline'
      }
    >
      {QUOTATION_STATUS_LABELS[status]}
    </Badge>
  );
}
