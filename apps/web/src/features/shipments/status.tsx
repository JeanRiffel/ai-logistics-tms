import { SHIPMENT_STATUSES, type Shipment } from '@tms/shared';
import { Badge } from '@/components/ui/badge';

export const SHIPMENT_STATUS_LABELS: Record<Shipment['status'], string> = {
  created: 'Created',
  dispatched: 'Dispatched',
  in_transit: 'In transit',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  returning: 'Returning',
  returned: 'Returned',
  lost: 'Lost',
  cancelled: 'Cancelled',
};

export const SHIPMENT_STATUS_FILTERS = [
  { label: 'All', value: undefined },
  ...SHIPMENT_STATUSES.map((status) => ({ label: SHIPMENT_STATUS_LABELS[status], value: status })),
];

export function ShipmentStatusBadge({ status }: { status: Shipment['status'] }) {
  return (
    <Badge
      variant={
        status === 'created'
          ? 'default'
          : status === 'lost' || status === 'returning' || status === 'returned'
            ? 'destructive'
            : status === 'cancelled'
              ? 'outline'
              : 'secondary'
      }
    >
      {SHIPMENT_STATUS_LABELS[status]}
    </Badge>
  );
}
