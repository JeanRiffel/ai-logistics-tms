import type { ApiClient } from '@tms/api-client';
import { CreateShipmentRequestSchema } from '@tms/shared';
import { callApi } from '@/lib/api/load';
import {
  failedForm,
  invalidForm,
  readText,
  validateForm,
  type FormState,
} from '@/lib/forms/form-state';

export type CreateShipmentResult =
  { ok: true; shipmentId: string } | { ok: false; state: FormState };

/** The logic of the "create shipment" button. The API decides whether the quotation is eligible. */
export async function createShipment(
  api: Pick<ApiClient, 'shipments'>,
  formData: FormData,
): Promise<CreateShipmentResult> {
  const input = validateForm(CreateShipmentRequestSchema, {
    quotationId: readText(formData, 'quotationId'),
  });
  if (!input.ok) {
    return {
      ok: false,
      state: invalidForm({}, {}, 'This quotation could not be identified. Reload the page.'),
    };
  }

  const result = await callApi('shipments.create', () => api.shipments.create(input.data), 'write');
  if (!result.ok) return { ok: false, state: failedForm(result.failure, {}) };

  return { ok: true, shipmentId: result.data.id };
}
