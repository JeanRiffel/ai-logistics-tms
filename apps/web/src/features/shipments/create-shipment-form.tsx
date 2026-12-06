'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/forms/form-message';
import { Button } from '@/components/ui/button';
import { IDLE_FORM } from '@/lib/forms/form-state';
import { createShipmentAction } from './actions';

export function CreateShipmentForm({ quotationId }: { quotationId: string }) {
  const [state, action, pending] = useActionState(createShipmentAction, IDLE_FORM);

  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <input type="hidden" name="quotationId" value={quotationId} />
      <p className="text-sm text-muted-foreground">
        The shipment keeps the selected carrier, service, price and promised date.
      </p>
      <Button type="submit" disabled={pending}>
        {pending ? 'Creating shipment…' : 'Create shipment'}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
