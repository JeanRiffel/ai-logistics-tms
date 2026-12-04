'use client';

import type { Carrier } from '@tms/shared';
import { useActionState } from 'react';
import { FormMessage } from '@/components/forms/form-message';
import { Button } from '@/components/ui/button';
import { IDLE_FORM } from '@/lib/forms/form-state';
import { setCarrierActiveAction } from './actions';

export function CarrierActiveForm({ carrier }: { carrier: Carrier }) {
  const [state, action, pending] = useActionState(setCarrierActiveAction, IDLE_FORM);

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="id" value={carrier.id} />
      {/* The wanted state, not a toggle: sending it twice has the same result. */}
      <input type="hidden" name="active" value={String(!carrier.active)} />
      <p className="text-sm text-muted-foreground">
        {carrier.active
          ? 'This carrier is asked for prices in new quotations. Deactivating it stops that; carriers are never deleted.'
          : 'This carrier is not asked for prices in new quotations.'}
      </p>
      <FormMessage state={state} />
      <Button type="submit" variant="outline" disabled={pending} className="self-start">
        {pending ? 'Saving…' : carrier.active ? 'Deactivate carrier' : 'Activate carrier'}
      </Button>
    </form>
  );
}
