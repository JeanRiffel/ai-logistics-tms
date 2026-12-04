'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/forms/form-message';
import { Button } from '@/components/ui/button';
import { IDLE_FORM } from '@/lib/forms/form-state';
import { requestQuotationAction } from './actions';

export function RequestQuotationForm({ orderId, label }: { orderId: string; label: string }) {
  const [state, action, pending] = useActionState(requestQuotationAction, IDLE_FORM);

  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <input type="hidden" name="orderId" value={orderId} />
      <Button type="submit" disabled={pending}>
        {pending ? 'Asking carriers…' : label}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
