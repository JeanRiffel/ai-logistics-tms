import type { ApiClient } from '@tms/api-client';
import { SignInRequestSchema, type SignInResponse } from '@tms/shared';
import { callApi } from '@/lib/api/load';
import {
  failedForm,
  invalidForm,
  readText,
  validateForm,
  type FormState,
} from '@/lib/forms/form-state';

export type SignInResult = { ok: true; session: SignInResponse } | { ok: false; state: FormState };

/** The logic of the sign-in form, apart from Next.js so it can be tested. */
export async function signIn(
  api: Pick<ApiClient, 'auth'>,
  formData: FormData,
): Promise<SignInResult> {
  const email = readText(formData, 'email');
  // The password is never sent back to refill the form.
  const values = { email };

  const input = validateForm(SignInRequestSchema, {
    email,
    password: readText(formData, 'password'),
  });
  if (!input.ok) {
    return { ok: false, state: invalidForm(input.fieldErrors, values, input.formError) };
  }

  const result = await callApi('auth.signIn', () => api.auth.signIn(input.data));
  if (result.ok) return { ok: true, session: result.data };

  const { failure } = result;
  if (failure.code !== 'INVALID_CREDENTIALS') {
    return { ok: false, state: failedForm(failure, values) };
  }
  return { ok: false, state: invalidForm({}, values, 'Wrong email or password.') };
}
