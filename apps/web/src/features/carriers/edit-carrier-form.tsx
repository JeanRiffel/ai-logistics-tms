'use client';

import type { Carrier } from '@tms/shared';
import { useActionState } from 'react';
import { FormMessage } from '@/components/forms/form-message';
import { TextField } from '@/components/forms/text-field';
import { Button } from '@/components/ui/button';
import { IDLE_FORM } from '@/lib/forms/form-state';
import { updateCarrierAction } from './actions';

export function EditCarrierForm({ carrier }: { carrier: Carrier }) {
  const [state, action, pending] = useActionState(updateCarrierAction, IDLE_FORM);
  const { values, fieldErrors } = state;

  return (
    <form action={action} noValidate className="flex flex-col gap-4">
      <input type="hidden" name="id" value={carrier.id} />
      <TextField
        label="Legal name"
        name="legalName"
        required
        defaultValue={values.legalName ?? carrier.legalName}
        error={fieldErrors.legalName}
      />
      <TextField
        label="Trade name (optional)"
        name="tradeName"
        hint="Leave blank to remove it. The CNPJ cannot be changed."
        defaultValue={values.tradeName ?? carrier.tradeName ?? ''}
        error={fieldErrors.tradeName}
      />
      <FormMessage state={state} />
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? 'Saving…' : 'Save changes'}
      </Button>
    </form>
  );
}
