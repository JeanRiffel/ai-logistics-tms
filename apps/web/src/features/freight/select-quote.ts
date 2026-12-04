import type { ApiClient } from '@tms/api-client';
import { SelectQuoteRequestSchema, UuidSchema } from '@tms/shared';
import { callApi } from '@/lib/api/load';
import {
  failedForm,
  invalidForm,
  readText,
  validateForm,
  type FormState,
} from '@/lib/forms/form-state';

export interface SelectQuoteResult {
  state: FormState;
  /** The quotation on screen no longer matches the stored one and must be read again. */
  stale: boolean;
}

/** The logic of the "select quote" buttons. The API decides whether the quote can be selected. */
export async function selectQuote(
  api: Pick<ApiClient, 'quotations'>,
  formData: FormData,
): Promise<SelectQuoteResult> {
  const id = UuidSchema.safeParse(readText(formData, 'quotationId'));
  const input = validateForm(SelectQuoteRequestSchema, {
    quoteId: readText(formData, 'quoteId'),
  });
  if (!id.success || !input.ok) {
    const message = 'This quote could not be identified. Reload the page and try again.';
    return { state: invalidForm({}, {}, message), stale: false };
  }

  const result = await callApi(
    'quotations.select',
    () => api.quotations.select(id.data, input.data),
    'write',
  );
  if (!result.ok) {
    // After any other failure, reading again would likely fail too and hide this message.
    const stale = ['conflict', 'business_rule', 'not_found'].includes(result.failure.kind);
    return { state: failedForm(result.failure, {}), stale };
  }

  return {
    state: { status: 'success', message: 'Quote selected.', fieldErrors: {}, values: {} },
    stale: true,
  };
}
