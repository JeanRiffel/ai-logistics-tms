'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/forms/form-message';
import { TextField } from '@/components/forms/text-field';
import { Button } from '@/components/ui/button';
import { IDLE_FORM } from '@/lib/forms/form-state';
import { registerCarrierAction } from './actions';

export function RegisterCarrierForm() {
  const [state, action, pending] = useActionState(registerCarrierAction, IDLE_FORM);
  const { values, fieldErrors } = state;

  return (
    // `noValidate`: one source of validation messages, the contract and the API.
    <form action={action} noValidate className="flex flex-col gap-4">
      <TextField
        label="Legal name"
        name="legalName"
        required
        defaultValue={values.legalName}
        error={fieldErrors.legalName}
      />
      <TextField
        label="Trade name (optional)"
        name="tradeName"
        defaultValue={values.tradeName}
        error={fieldErrors.tradeName}
      />
      <TextField
        label="CNPJ"
        name="cnpj"
        required
        inputMode="numeric"
        hint="14 digits; punctuation is accepted."
        defaultValue={values.cnpj}
        error={fieldErrors.cnpj}
      />
      <FormMessage state={state} />
      <Button type="submit" disabled={pending}>
        {pending ? 'Registering…' : 'Register carrier'}
      </Button>
    </form>
  );
}
