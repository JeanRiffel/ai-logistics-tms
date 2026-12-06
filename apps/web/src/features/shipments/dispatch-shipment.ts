import type { ApiClient } from '@tms/api-client';
import { DispatchShipmentRequestSchema, UuidSchema } from '@tms/shared';
import { callApi } from '@/lib/api/load';
import {
  failedForm,
  invalidForm,
  readText,
  validateForm,
  type FormState,
} from '@/lib/forms/form-state';

export type DispatchShipmentResult =
  { ok: true; shipmentId: string } | { ok: false; state: FormState };

/** The logic of the dispatch form: the carrier's tracking code, checked by the API's contract. */
export async function dispatchShipment(
  api: Pick<ApiClient, 'shipments'>,
  formData: FormData,
): Promise<DispatchShipmentResult> {
  const values = { trackingCode: readText(formData, 'trackingCode') };

  const id = UuidSchema.safeParse(readText(formData, 'id'));
  if (!id.success) {
    const message = 'This shipment could not be identified. Reload the page and try again.';
    return { ok: false, state: invalidForm({}, values, message) };
  }

  const input = validateForm(DispatchShipmentRequestSchema, values);
  if (!input.ok) {
    return { ok: false, state: invalidForm(input.fieldErrors, values, input.formError) };
  }

  const result = await callApi(
    'shipments.dispatch',
    () => api.shipments.dispatch(id.data, input.data),
    'write',
  );
  if (!result.ok) return { ok: false, state: failedForm(result.failure, values) };

  return { ok: true, shipmentId: result.data.id };
}
