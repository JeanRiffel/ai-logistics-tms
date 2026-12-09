import type { ApiClient } from '@tms/api-client';
import { OpenOccurrenceRequestSchema } from '@tms/shared';
import { callApi } from '@/lib/api/load';
import {
  failedForm,
  invalidForm,
  readText,
  validateForm,
  type FormState,
} from '@/lib/forms/form-state';

export type OpenOccurrenceResult =
  { ok: true; occurrenceId: string } | { ok: false; state: FormState };

const FIELDS = [
  'shipmentId',
  'trackingEventId',
  'type',
  'severity',
  'cause',
  'description',
] as const;

/**
 * The logic of the "open occurrence" form. `actor` is the demo operator, supplied by the server.
 * The shipment may be left out when a tracking event identifies it; the API checks that they match.
 */
export async function openOccurrence(
  api: Pick<ApiClient, 'occurrences'>,
  formData: FormData,
  actor: string,
): Promise<OpenOccurrenceResult> {
  const values: Record<string, string> = {};
  const input: Record<string, unknown> = { actor };
  for (const field of FIELDS) {
    const value = readText(formData, field);
    values[field] = value;
    if (value.trim() !== '') input[field] = field.endsWith('Id') ? value.trim() : value;
  }

  const parsed = validateForm(OpenOccurrenceRequestSchema, input);
  // The contract documents that the shipment is required without a tracking event. The API checks
  // it too, but its answer names the field without the `body.` prefix, so it would not land on it.
  const shipmentMissing = input.shipmentId === undefined && input.trackingEventId === undefined;
  if (!parsed.ok || shipmentMissing) {
    const fieldErrors = parsed.ok ? {} : parsed.fieldErrors;
    if (shipmentMissing) fieldErrors.shipmentId ??= 'This field is required.';
    const formError = parsed.ok ? undefined : parsed.formError;
    return { ok: false, state: invalidForm(fieldErrors, values, formError) };
  }

  const result = await callApi(
    'occurrences.open',
    () => api.occurrences.open(parsed.data),
    'write',
  );
  if (!result.ok) return { ok: false, state: failedForm(result.failure, values) };

  return { ok: true, occurrenceId: result.data.id };
}
