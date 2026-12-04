import type { ApiClient } from '@tms/api-client';
import { CreateQuotationRequestSchema } from '@tms/shared';
import { callApi } from '@/lib/api/load';
import {
  failedForm,
  invalidForm,
  readText,
  validateForm,
  type FormState,
} from '@/lib/forms/form-state';

export type RequestQuotationResult =
  { ok: true; quotationId: string } | { ok: false; state: FormState };

/** The logic of the "request quotation" button, apart from Next.js so it can be tested. */
export async function requestQuotation(
  api: Pick<ApiClient, 'quotations'>,
  formData: FormData,
): Promise<RequestQuotationResult> {
  const input = validateForm(CreateQuotationRequestSchema, {
    orderId: readText(formData, 'orderId'),
  });
  if (!input.ok) {
    return {
      ok: false,
      state: invalidForm({}, {}, 'This order could not be identified. Reload the page.'),
    };
  }

  const result = await callApi(
    'quotations.create',
    () => api.quotations.create(input.data),
    'write',
  );
  if (!result.ok) return { ok: false, state: failedForm(result.failure, {}) };

  return { ok: true, quotationId: result.data.id };
}
