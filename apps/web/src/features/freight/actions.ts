'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { getApiClient } from '@/lib/api/server';
import type { FormState } from '@/lib/forms/form-state';
import { requestQuotation } from './request-quotation';
import { selectQuote } from './select-quote';

// Public endpoints like every Server Action: check the caller here once authentication exists.
export async function requestQuotationAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const result = await requestQuotation(getApiClient(), formData);
  if (!result.ok) return result.state;
  // Outside any try/catch: `redirect` works by throwing.
  redirect(`/freight/${encodeURIComponent(result.quotationId)}?created=1`);
}

export async function selectQuoteAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { state, stale } = await selectQuote(getApiClient(), formData);
  if (stale) refresh();
  return state;
}
