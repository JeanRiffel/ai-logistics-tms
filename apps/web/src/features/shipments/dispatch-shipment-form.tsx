'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/forms/form-message';
import { TextField } from '@/components/forms/text-field';
import { Button } from '@/components/ui/button';
import { IDLE_FORM } from '@/lib/forms/form-state';
import { dispatchShipmentAction } from './actions';

export function DispatchShipmentForm({ shipmentId }: { shipmentId: string }) {
  const [state, action, pending] = useActionState(dispatchShipmentAction, IDLE_FORM);
  const { values, fieldErrors } = state;

  return (
    <form action={action} noValidate className="flex max-w-md flex-col gap-4">
      <input type="hidden" name="id" value={shipmentId} />
      <TextField
        label="Tracking code"
        name="trackingCode"
        required
        maxLength={100}
        autoComplete="off"
        defaultValue={values.trackingCode ?? ''}
        error={fieldErrors.trackingCode}
        hint="Issued by the carrier. Recording the dispatch does not contact the carrier, and the order is marked as shipped."
      />
      <FormMessage state={state} />
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? 'Recording dispatch…' : 'Record dispatch'}
      </Button>
    </form>
  );
}
