'use client';

import { OCCURRENCE_SEVERITIES, OCCURRENCE_TYPES } from '@tms/shared';
import { startTransition, useActionState } from 'react';
import { FormMessage } from '@/components/forms/form-message';
import { SelectField } from '@/components/forms/select-field';
import { TextAreaField } from '@/components/forms/text-area-field';
import { TextField } from '@/components/forms/text-field';
import { Button } from '@/components/ui/button';
import { IDLE_FORM } from '@/lib/forms/form-state';
import { openOccurrenceAction } from './actions';
import { OCCURRENCE_SEVERITY_LABELS, OCCURRENCE_TYPE_LABELS } from './status';

export function OpenOccurrenceForm({
  shipmentId,
  trackingEventId,
}: {
  /** Filled in when the form is reached from a shipment. */
  shipmentId?: string | undefined;
  /** The tracking event that is the evidence, when reached from the timeline. */
  trackingEventId?: string | undefined;
}) {
  const [state, action, pending] = useActionState(openOccurrenceAction, IDLE_FORM);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    // Submitting from here keeps React from resetting what was typed.
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => action(formData));
  }

  const field = (name: string, initial = '') => ({
    name,
    defaultValue: state.values[name] ?? initial,
    error: state.fieldErrors[name],
  });

  return (
    <form action={action} onSubmit={submit} noValidate className="flex max-w-2xl flex-col gap-4">
      {trackingEventId && <input type="hidden" name="trackingEventId" value={trackingEventId} />}
      <TextField
        label="Shipment ID"
        required={!trackingEventId}
        autoComplete="off"
        hint={
          trackingEventId
            ? 'Raised from a tracking event, which identifies the shipment.'
            : 'Use "Report an occurrence" on a shipment to fill it in.'
        }
        readOnly={Boolean(trackingEventId)}
        {...field('shipmentId', shipmentId)}
      />
      {state.fieldErrors.trackingEventId && (
        <p className="text-xs text-destructive">{state.fieldErrors.trackingEventId}</p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Type" required {...field('type')}>
          <option value="">Select…</option>
          {OCCURRENCE_TYPES.map((type) => (
            <option key={type} value={type}>
              {OCCURRENCE_TYPE_LABELS[type]}
            </option>
          ))}
        </SelectField>
        <SelectField label="Severity" required {...field('severity')}>
          <option value="">Select…</option>
          {OCCURRENCE_SEVERITIES.map((severity) => (
            <option key={severity} value={severity}>
              {OCCURRENCE_SEVERITY_LABELS[severity]}
            </option>
          ))}
        </SelectField>
      </div>
      <TextField
        label="Cause"
        required
        maxLength={100}
        hint="A short reason, e.g. hub congestion. With the shipment and type it identifies the problem: an active occurrence with the same cause cannot be opened twice."
        {...field('cause')}
      />
      <TextAreaField
        label="Description"
        required
        maxLength={2000}
        rows={5}
        hint="What happened and what is known so far."
        {...field('description')}
      />
      <FormMessage state={state} />
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? 'Opening…' : 'Open occurrence'}
      </Button>
    </form>
  );
}
