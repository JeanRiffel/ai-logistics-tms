'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { getApiClient } from '@/lib/api/server';
import { cancelRecord } from '@/lib/forms/cancel-record';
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

export async function cancelOrderAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const result = await cancelRecord(formData, 'orders.cancel', (id) =>
    getApiClient().orders.cancel(id),
  );
  if (!result.ok) {
    if (result.stale) refresh();
    return result.state;
  }
  redirect(`/orders/${encodeURIComponent(result.id)}?cancelled=1`);
}
