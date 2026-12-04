import type { ApiFailure } from '@/lib/api/public-error';

/** State returned by every form's Server Action, for `useActionState`. */
export interface FormState {
  status: 'idle' | 'success' | 'error';
  message?: string;
  requestId?: string | undefined;
  fieldErrors: Record<string, string>;
  /** What the user typed, to refill the fields: React resets a form after its action runs. */
  values: Record<string, string>;
}

export const IDLE_FORM: FormState = { status: 'idle', fieldErrors: {}, values: {} };

export function readText(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

/** The part of a Zod schema used here, so the contracts of `@tms/shared` can be passed as is. */
interface Schema<T> {
  safeParse(input: unknown):
    | { success: true; data: T }
    | {
        success: false;
        error: { issues: readonly { path: readonly PropertyKey[]; message: string }[] };
      };
}

/**
 * Validates form input against a request contract before calling the API. Errors are keyed like
 * the API's own (`cnpj`, `recipient.name`); one without a field is returned as `formError`.
 */
export function validateForm<T>(
  schema: Schema<T>,
  input: Record<string, unknown>,
):
  | { ok: true; data: T }
  | { ok: false; fieldErrors: Record<string, string>; formError: string | undefined } {
  const result = schema.safeParse(input);
  if (result.success) return { ok: true, data: result.data };

  const fieldErrors: Record<string, string> = {};
  let formError: string | undefined;
  for (const { path, message } of result.error.issues) {
    if (path.length === 0) {
      formError ??= message;
      continue;
    }
    const value = path.reduce<unknown>(
      (node, key) => (node as Record<PropertyKey, unknown> | undefined)?.[key],
      input,
    );
    const missing = value === undefined || (typeof value === 'string' && value.trim() === '');
    fieldErrors[path.join('.')] ??= missing ? 'This field is required.' : message;
  }
  return { ok: false, fieldErrors, formError };
}

export function invalidForm(
  fieldErrors: Record<string, string>,
  values: Record<string, string>,
  formError = 'Correct the highlighted fields.',
): FormState {
  return { status: 'error', message: formError, fieldErrors, values };
}

export function failedForm(failure: ApiFailure, values: Record<string, string>): FormState {
  return {
    status: 'error',
    message: failure.message,
    requestId: failure.requestId,
    fieldErrors: failure.fieldErrors,
    values,
  };
}
