'use client';

import { startTransition, useActionState, useState } from 'react';
import { FormMessage } from '@/components/forms/form-message';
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
import { IDLE_FORM, type FormState } from '@/lib/forms/form-state';

/**
 * A button for a step on one record that cannot be undone: it asks first, then submits the record's
 * `id` to the Server Action. Keep it mounted when the step stops being offered (`offered`): a
 * refusal comes with a refreshed page, and its reason must stay on screen.
 */
export function ConfirmActionForm({
  action,
  id,
  offered,
  label,
  title,
  description,
  confirmLabel,
  dismissLabel,
}: {
  action: (previous: FormState, formData: FormData) => Promise<FormState>;
  id: string;
  offered: boolean;
  label: string;
  title: string;
  description: string;
  confirmLabel: string;
  dismissLabel: string;
}) {
  const [state, submit, pending] = useActionState(action, IDLE_FORM);
  const [confirming, setConfirming] = useState(false);

  function confirm() {
    setConfirming(false);
    const formData = new FormData();
    formData.set('id', id);
    startTransition(() => submit(formData));
  }

  return (
    <div className="flex flex-col items-start gap-2">
      {offered && (
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => setConfirming(true)}
        >
          {label}
        </Button>
      )}
      <FormMessage state={state} />
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{title}</AlertDialogTitle>
            <AlertDialogDescription>{description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{dismissLabel}</AlertDialogCancel>
            <AlertDialogAction onClick={confirm}>{confirmLabel}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
