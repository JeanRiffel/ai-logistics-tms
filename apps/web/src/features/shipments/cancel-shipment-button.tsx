import type { Shipment } from '@tms/shared';
import { ConfirmActionForm } from '@/components/forms/confirm-action-form';
import { cancelShipmentAction } from './actions';

export function CancelShipmentButton({ shipment }: { shipment: Pick<Shipment, 'id' | 'status'> }) {
  return (
    <ConfirmActionForm
      action={cancelShipmentAction}
      id={shipment.id}
      // The API cancels a shipment only before its dispatch.
      offered={shipment.status === 'created'}
      label="Cancel shipment"
      title="Cancel this shipment?"
      description="It will not be dispatched. The order is not cancelled. This cannot be undone."
      confirmLabel="Cancel shipment"
      dismissLabel="Keep shipment"
    />
  );
}
