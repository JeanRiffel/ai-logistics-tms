import type { TrackingEvent } from '@tms/shared';
import { Badge } from '@/components/ui/badge';

type NormalizedStatus = TrackingEvent['normalizedStatus'];

export const NORMALIZED_STATUS_LABELS: Record<NormalizedStatus, string> = {
  dispatched: 'Dispatched',
  in_transit: 'In transit',
  out_for_delivery: 'Out for delivery',
  delivery_attempt_failed: 'Delivery attempt failed',
  delivered: 'Delivered',
  returning: 'Returning',
  returned: 'Returned',
  lost: 'Lost',
  unknown: 'Not recognised',
};

export function NormalizedStatusBadge({ status }: { status: NormalizedStatus }) {
  return (
    <Badge
      variant={
        status === 'delivered'
          ? 'default'
          : status === 'lost' || status === 'delivery_attempt_failed'
            ? 'destructive'
            : status === 'unknown'
              ? 'outline'
              : 'secondary'
      }
    >
      {NORMALIZED_STATUS_LABELS[status]}
    </Badge>
  );
}
