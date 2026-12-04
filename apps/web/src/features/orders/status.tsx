import { ORDER_STATUSES, type Order } from '@tms/shared';
import { Badge } from '@/components/ui/badge';

export const ORDER_STATUS_LABELS: Record<Order['status'], string> = {
  received: 'Received',
  pending_data: 'Pending data',
  ready_to_ship: 'Ready to ship',
  shipped: 'Shipped',
  cancelled: 'Cancelled',
};

/**
 * Filter choices. `received` is left out: the API resolves it during creation and never stores it
 * (docs/specifications/orders-001-order-intake.md).
 */
export const ORDER_STATUS_FILTERS = [
  { label: 'All', value: undefined },
  ...ORDER_STATUSES.filter((status) => status !== 'received').map((status) => ({
    label: ORDER_STATUS_LABELS[status],
    value: status,
  })),
];

export function OrderStatusBadge({ status }: { status: Order['status'] }) {
  return (
    <Badge
      variant={
        status === 'ready_to_ship' ? 'default' : status === 'cancelled' ? 'outline' : 'secondary'
      }
    >
      {ORDER_STATUS_LABELS[status]}
    </Badge>
  );
}
