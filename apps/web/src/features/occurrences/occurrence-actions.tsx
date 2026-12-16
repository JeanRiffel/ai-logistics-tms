'use client';

import { RESOLUTION_OUTCOMES, type Occurrence } from '@tms/shared';
import { startTransition, useActionState, useState } from 'react';
import { FormMessage } from '@/components/forms/form-message';
import { SelectField } from '@/components/forms/select-field';
import { TextAreaField } from '@/components/forms/text-area-field';
import { TextField } from '@/components/forms/text-field';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { IDLE_FORM } from '@/lib/forms/form-state';
import { occurrenceStepAction } from './actions';
import { STEPS_BY_STATUS, type OccurrenceStep } from './occurrence-steps';
import { RESOLUTION_OUTCOME_LABELS } from './status';

/** Steps that change the status in a way only another step can undo: confirmed first. */
const CONFIRMATIONS: Partial<
  Record<OccurrenceStep, { title: string; description: string; confirm: string }>
> = {
  resolve: {
    title: 'Resolve this occurrence?',
    description:
      'It moves to Resolved with this outcome and summary. It still accepts notes, and is closed once the resolution is confirmed.',
    confirm: 'Resolve',
  },
  close_resolved: {
    title: 'Close this occurrence?',
    description:
      'This confirms the resolution and moves it to Closed. A closed occurrence accepts no notes; only reopening changes it.',
    confirm: 'Close',
  },
  close_false_positive: {
    title: 'Close as a false positive?',
    description:
      'It moves to Closed without a resolution, with your reason in the history. Only reopening changes it afterwards.',
    confirm: 'Close as false positive',
  },
  reopen: {
    title: 'Reopen this occurrence?',
    description:
      'It moves back to Open and its resolution is cleared. The earlier entries stay in the history.',
    confirm: 'Reopen',
  },
};

interface Pending {
  step: OccurrenceStep;
  formData: FormData;
}

/**
 * The handling steps offered for the occurrence's status. One action state serves every form, so
 * the outcome stays on screen when the answer removes the form that was used.
 */
export function OccurrenceActions({
  occurrence,
  operator,
}: {
  occurrence: Pick<Occurrence, 'id' | 'status' | 'assignee' | 'updatedAt'>;
  /** The demo identity recorded as the actor, shown next to the buttons. */
  operator: string;
}) {
  const [state, action, pending] = useActionState(occurrenceStepAction, IDLE_FORM);
  const [confirming, setConfirming] = useState<Pending | null>(null);
  const steps = STEPS_BY_STATUS[occurrence.status];
  const { values, fieldErrors } = state;

  function submit(step: OccurrenceStep) {
    return (event: React.FormEvent<HTMLFormElement>) => {
      // Submitting from here keeps React from resetting what was typed.
      event.preventDefault();
      const form = event.currentTarget;
      const formData = new FormData(form);
      // Incomplete input is refused (by the form schema or the API) without changing anything, so
      // it needs no confirmation.
      if (CONFIRMATIONS[step] && form.checkValidity()) setConfirming({ step, formData });
      else startTransition(() => action(formData));
    };
  }

  function confirm() {
    if (!confirming) return;
    const { formData } = confirming;
    setConfirming(null);
    startTransition(() => action(formData));
  }

  const field = (step: OccurrenceStep, name: string) => ({
    name: `${step}.${name}`,
    defaultValue: values[`${step}.${name}`] ?? '',
    error: fieldErrors[`${step}.${name}`],
  });

  const form = (step: OccurrenceStep, title: string, children: React.ReactNode) => (
    // A new version of the occurrence empties the fields; refused input comes back in `values`.
    <form
      key={`${step}-${occurrence.updatedAt}`}
      action={action}
      onSubmit={submit(step)}
      noValidate
      aria-label={title}
      className="flex flex-col gap-3 rounded-lg border p-4"
    >
      <h3 className="font-medium">{title}</h3>
      <input type="hidden" name="id" value={occurrence.id} />
      <input type="hidden" name="step" value={step} />
      {children}
    </form>
  );

  const dialog = confirming && CONFIRMATIONS[confirming.step];

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Steps are recorded in the history as <span className="font-medium">{operator}</span> (demo
        identity).
      </p>
      <FormMessage state={state} />
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {steps.includes('assign') &&
          form(
            'assign',
            occurrence.assignee ? 'Reassign owner' : 'Assign owner',
            <>
              <TextField
                label="Owner"
                required
                maxLength={100}
                autoComplete="off"
                hint={
                  occurrence.assignee
                    ? `Replaces ${occurrence.assignee}. Free text: there is no user directory yet.`
                    : 'Who handles it. Free text: there is no user directory yet. Assigning starts the work (In progress).'
                }
                {...field('assign', 'assignee')}
              />
              <TextAreaField
                label="Note (optional)"
                maxLength={2000}
                {...field('assign', 'note')}
              />
              <Button type="submit" disabled={pending} className="self-start">
                {occurrence.assignee ? 'Reassign' : 'Assign'}
              </Button>
            </>,
          )}

        {steps.includes('note') &&
          form(
            'note',
            'Add investigation note',
            <>
              <TextAreaField
                label="Note"
                required
                maxLength={2000}
                hint="Notes do not change the status."
                {...field('note', 'note')}
              />
              <Button type="submit" variant="outline" disabled={pending} className="self-start">
                Add note
              </Button>
            </>,
          )}

        {steps.includes('resolve') &&
          form(
            'resolve',
            'Resolve',
            <>
              <SelectField label="Outcome" required {...field('resolve', 'outcome')}>
                <option value="">Select…</option>
                {RESOLUTION_OUTCOMES.map((outcome) => (
                  <option key={outcome} value={outcome}>
                    {RESOLUTION_OUTCOME_LABELS[outcome]}
                  </option>
                ))}
              </SelectField>
              <TextAreaField
                label="Summary"
                required
                maxLength={2000}
                hint="What was done and how it ended."
                {...field('resolve', 'summary')}
              />
              <Button type="submit" disabled={pending} className="self-start">
                Resolve…
              </Button>
            </>,
          )}

        {steps.includes('close_resolved') &&
          form(
            'close_resolved',
            'Confirm the resolution and close',
            <>
              <TextAreaField
                label="Closing note (optional)"
                maxLength={2000}
                {...field('close_resolved', 'note')}
              />
              <Button type="submit" disabled={pending} className="self-start">
                Close occurrence…
              </Button>
            </>,
          )}

        {steps.includes('close_false_positive') &&
          form(
            'close_false_positive',
            'Close as a false positive',
            <>
              <TextAreaField
                label="Reason"
                required
                maxLength={2000}
                hint="Why this should never have been raised. Required."
                {...field('close_false_positive', 'note')}
              />
              <Button type="submit" variant="outline" disabled={pending} className="self-start">
                Close as false positive…
              </Button>
            </>,
          )}

        {steps.includes('reopen') &&
          form(
            'reopen',
            'Reopen',
            <>
              <TextAreaField
                label="Why it came back (optional)"
                maxLength={2000}
                {...field('reopen', 'note')}
              />
              <Button type="submit" disabled={pending} className="self-start">
                Reopen…
              </Button>
            </>,
          )}
      </div>

      <AlertDialog
        open={dialog !== undefined && dialog !== null}
        onOpenChange={(open) => !open && setConfirming(null)}
      >
        {dialog && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{dialog.title}</AlertDialogTitle>
              <AlertDialogDescription>
                {dialog.description} The step is recorded as {operator}.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={confirm}>{dialog.confirm}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </div>
  );
}
