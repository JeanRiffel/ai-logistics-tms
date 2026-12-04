'use client';

import { BRAZILIAN_STATES, ORDER_LIMITS } from '@tms/shared';
import { startTransition, useActionState, useRef, useState } from 'react';
import { FormMessage } from '@/components/forms/form-message';
import { SelectField } from '@/components/forms/select-field';
import { TextField } from '@/components/forms/text-field';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatInteger } from '@/lib/format';
import { IDLE_FORM } from '@/lib/forms/form-state';
import { createOrderAction } from './actions';
import { itemPrefixes } from './create-order';

/** The contract's limit on `items`. */
const MAX_ITEMS = 100;

export function OrderForm() {
  const [state, action, pending] = useActionState(createOrderAction, IDLE_FORM);
  // Without JavaScript the page is rendered again with what was sent, rows included.
  const [rows, setRows] = useState(() =>
    Array.from({ length: Math.max(itemPrefixes(state.values).length, 1) }, (_, key) => key),
  );
  const nextKey = useRef(rows.length);
  // Errors are numbered by the position each row had when sent; rows may be removed afterwards.
  const [sentRows, setSentRows] = useState(rows);

  /** Submitting from here keeps React from resetting the long form after the action. */
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setSentRows(rows);
    startTransition(() => action(formData));
  }

  const field = (name: string) => ({
    name,
    defaultValue: state.values[name],
    error: state.fieldErrors[name],
  });

  return (
    <form action={action} onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Group title="Order">
        <TextField label="Source" hint="Where the order came from." {...field('source')} />
        <TextField
          label="External reference"
          hint="Unique within the source."
          {...field('externalReference')}
        />
        <TextField
          label="Declared value (R$)"
          inputMode="decimal"
          hint="For example 1.234,56."
          {...field('declaredValueCents')}
        />
      </Group>

      <Group title="Recipient">
        <TextField label="Name" {...field('recipient.name')} />
        <TextField label="CPF or CNPJ" {...field('recipient.document')} />
        <TextField label="Email (optional)" type="email" {...field('recipient.email')} />
        <TextField label="Phone (optional)" type="tel" {...field('recipient.phone')} />
      </Group>

      <Group title="Delivery address">
        <TextField label="CEP" inputMode="numeric" {...field('deliveryAddress.cep')} />
        <TextField label="Street" {...field('deliveryAddress.street')} />
        <TextField label="Number" {...field('deliveryAddress.number')} />
        <TextField label="Complement (optional)" {...field('deliveryAddress.complement')} />
        <TextField label="District" {...field('deliveryAddress.district')} />
        <TextField label="City" {...field('deliveryAddress.city')} />
        <SelectField label="State (UF)" {...field('deliveryAddress.state')}>
          <option value="">Select…</option>
          {BRAZILIAN_STATES.map((uf) => (
            <option key={uf} value={uf}>
              {uf}
            </option>
          ))}
        </SelectField>
      </Group>

      <Card>
        <CardHeader>
          <CardTitle>Items</CardTitle>
          <CardDescription>
            Weight and dimensions are per unit: give all four or none. Without them the order stays
            pending data and cannot be quoted.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {rows.map((key, index) => {
            const sentIndex = sentRows.indexOf(key);
            const item = (name: string) => ({
              name: `items.${index}.${name}`,
              defaultValue: state.values[`items.${index}.${name}`],
              error: state.fieldErrors[`items.${sentIndex}.${name}`],
            });
            const itemError = state.fieldErrors[`items.${sentIndex}`];
            return (
              <fieldset key={key} className="rounded-lg border p-4">
                <legend className="px-1 text-sm font-medium">Item {index + 1}</legend>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <TextField label="SKU" {...item('sku')} />
                  <TextField label="Description" {...item('description')} />
                  <TextField label="Quantity" inputMode="numeric" {...item('quantity')} />
                  <TextField
                    label="Unit value (R$)"
                    inputMode="decimal"
                    {...item('unitValueCents')}
                  />
                  <TextField
                    label="Weight (g)"
                    inputMode="numeric"
                    hint={`Up to ${formatInteger(ORDER_LIMITS.weightGrams)} g.`}
                    {...item('weightGrams')}
                  />
                  <TextField label="Length (mm)" inputMode="numeric" {...item('lengthMm')} />
                  <TextField label="Width (mm)" inputMode="numeric" {...item('widthMm')} />
                  <TextField label="Height (mm)" inputMode="numeric" {...item('heightMm')} />
                </div>
                {itemError && <p className="mt-2 text-xs text-destructive">{itemError}</p>}
                {rows.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="mt-2"
                    onClick={() => setRows(rows.filter((row) => row !== key))}
                  >
                    Remove item {index + 1}
                  </Button>
                )}
              </fieldset>
            );
          })}
          {state.fieldErrors.items && (
            <p className="text-xs text-destructive">{state.fieldErrors.items}</p>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            disabled={rows.length >= MAX_ITEMS}
            onClick={() => setRows([...rows, nextKey.current++])}
          >
            Add item
          </Button>
        </CardContent>
      </Card>

      <FormMessage state={state} />
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? 'Creating…' : 'Create order'}
      </Button>
    </form>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
      </CardContent>
    </Card>
  );
}
