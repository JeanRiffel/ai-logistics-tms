import { UuidSchema } from '@tms/shared';
import { callApi } from '@/lib/api/load';
import { failedForm, invalidForm, readText, type FormState } from '@/lib/forms/form-state';

export type CancelResult =
  | { ok: true; id: string }
  /** `stale`: the record changed or is gone, so the page should be read again. */
  | { ok: false; state: FormState; stale: boolean };

/** The logic shared by the cancel buttons: the API decides whether the record can be cancelled. */
export async function cancelRecord(
  formData: FormData,
  context: string,
  cancel: (id: string) => Promise<{ id: string }>,
): Promise<CancelResult> {
  const id = UuidSchema.safeParse(readText(formData, 'id'));
  if (!id.success) {
    const message = 'This record could not be identified. Reload the page and try again.';
    return { ok: false, state: invalidForm({}, {}, message), stale: false };
  }

  const result = await callApi(context, () => cancel(id.data), 'write');
  if (!result.ok) {
    const stale = ['conflict', 'business_rule', 'not_found'].includes(result.failure.kind);
    return { ok: false, state: failedForm(result.failure, {}), stale };
  }
  return { ok: true, id: result.data.id };
}
