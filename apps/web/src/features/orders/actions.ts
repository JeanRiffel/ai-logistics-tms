'use server';

import { redirect } from 'next/navigation';
import { getApiClient } from '@/lib/api/server';
import type { FormState } from '@/lib/forms/form-state';
import { createOrder } from './create-order';

// A public endpoint like every Server Action: check the caller here once authentication exists.
export async function createOrderAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const result = await createOrder(getApiClient(), formData);
  if (!result.ok) return result.state;
  // Outside any try/catch: `redirect` works by throwing.
  redirect(`/orders/${encodeURIComponent(result.orderId)}?created=1`);
}
