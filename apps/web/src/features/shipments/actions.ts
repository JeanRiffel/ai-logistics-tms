'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { getApiClient } from '@/lib/api/server';
import { cancelRecord } from '@/lib/forms/cancel-record';
import type { FormState } from '@/lib/forms/form-state';
import { createShipment } from './create-shipment';
import { dispatchShipment } from './dispatch-shipment';

// Public endpoints like every Server Action: check the caller here once authentication exists.
export async function createShipmentAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const result = await createShipment(getApiClient(), formData);
  if (!result.ok) return result.state;
  // Outside any try/catch: `redirect` works by throwing.
  redirect(`/shipments/${encodeURIComponent(result.shipmentId)}?created=1`);
}

export async function dispatchShipmentAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const result = await dispatchShipment(getApiClient(), formData);
  if (!result.ok) return result.state;
  // The form is gone once the shipment is dispatched, so the confirmation lives on the page.
  redirect(`/shipments/${encodeURIComponent(result.shipmentId)}?dispatched=1`);
}

export async function cancelShipmentAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const result = await cancelRecord(formData, 'shipments.cancel', (id) =>
    getApiClient().shipments.cancel(id),
  );
  if (!result.ok) {
    if (result.stale) refresh();
    return result.state;
  }
  redirect(`/shipments/${encodeURIComponent(result.id)}?cancelled=1`);
}
