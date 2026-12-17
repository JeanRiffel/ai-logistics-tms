'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { getApiClient } from '@/lib/api/server';
import type { FormState } from '@/lib/forms/form-state';
import { DONE_MESSAGES, performOccurrenceStep } from './occurrence-steps';
import { openOccurrence } from './open-occurrence';

// Public endpoints like every Server Action: the API checks the session and records the signed-in
// user as the actor, so nothing about the actor is sent from here.
export async function openOccurrenceAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const result = await openOccurrence(getApiClient(), formData);
  if (!result.ok) return result.state;
  // Outside any try/catch: `redirect` works by throwing.
  redirect(`/occurrences/${encodeURIComponent(result.occurrenceId)}?done=opened`);
}

export async function occurrenceStepAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const result = await performOccurrenceStep(getApiClient(), formData);
  if (!result.ok) {
    if (result.stale) refresh();
    return result.state;
  }
  refresh();
  // No values: the fields are emptied once the step is recorded.
  return { status: 'success', message: DONE_MESSAGES[result.step], fieldErrors: {}, values: {} };
}
