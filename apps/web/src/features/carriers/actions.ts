'use server';

import { refresh } from 'next/cache';
import { getApiClient } from '@/lib/api/server';
import type { FormState } from '@/lib/forms/form-state';
import { registerCarrier } from './register-carrier';

// A Server Action is a public endpoint: anyone who can reach the web app can call it directly.
// Once authentication exists, every action must check the caller here.
export async function registerCarrierAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const state = await registerCarrier(getApiClient(), formData);
  // Renders the page again in the same response, so the list includes the new carrier.
  if (state.status === 'success') refresh();
  return state;
}
