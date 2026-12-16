import type { Order } from '@tms/shared';
import { ConfirmActionForm } from '@/components/forms/confirm-action-form';
import { cancelOrderAction } from './actions';

/** The statuses the API cancels from: anything not yet shipped or cancelled. */
const CANCELLABLE: ReadonlySet<Order['status']> = new Set([
  'received',
  'pending_data',
  'ready_to_ship',
]);

export function CancelOrderButton({ order }: { order: Pick<Order, 'id' | 'status'> }) {
  return (
    <ConfirmActionForm
      action={cancelOrderAction}
      id={order.id}
      offered={CANCELLABLE.has(order.status)}
      label="Cancel order"
      title="Cancel this order?"
      description="Its open shipment, if it has one, is cancelled with it. This cannot be undone."
      confirmLabel="Cancel order"
      dismissLabel="Keep order"
    />
  );
}
