import type { ApiClient } from '@tms/api-client';
import { UpdateCarrierRequestSchema, UuidSchema } from '@tms/shared';
import { callApi } from '@/lib/api/load';
import {
  failedForm,
  invalidForm,
  readText,
  validateForm,
  type FormState,
} from '@/lib/forms/form-state';

const UNKNOWN_CARRIER = 'This carrier could not be identified. Reload the page and try again.';

/** The logic of the edit form. `active` is not sent, so saving never (de)activates a carrier. */
export async function updateCarrier(
  api: Pick<ApiClient, 'carriers'>,
  formData: FormData,
): Promise<FormState> {
  const values = {
    legalName: readText(formData, 'legalName'),
    tradeName: readText(formData, 'tradeName'),
  };

  const id = UuidSchema.safeParse(readText(formData, 'id'));
  if (!id.success) return invalidForm({}, values, UNKNOWN_CARRIER);

  const input = validateForm(UpdateCarrierRequestSchema, {
    legalName: values.legalName,
    // A blank trade name clears it.
    tradeName: values.tradeName.trim() || null,
  });
  if (!input.ok) return invalidForm(input.fieldErrors, values, input.formError);

  const result = await callApi(
    'carriers.update',
    () => api.carriers.update(id.data, input.data),
    'write',
  );
  if (!result.ok) return failedForm(result.failure, values);

  // No values: the fields are refilled from the saved carrier.
  return { status: 'success', message: 'Changes saved.', fieldErrors: {}, values: {} };
}

/** The logic of the activate/deactivate button. */
export async function setCarrierActive(
  api: Pick<ApiClient, 'carriers'>,
  formData: FormData,
): Promise<FormState> {
  const id = UuidSchema.safeParse(readText(formData, 'id'));
  const active = readText(formData, 'active');
  if (!id.success || (active !== 'true' && active !== 'false')) {
    return invalidForm({}, {}, UNKNOWN_CARRIER);
  }

  const result = await callApi(
    'carriers.update',
    () => api.carriers.update(id.data, { active: active === 'true' }),
    'write',
  );
  if (!result.ok) return failedForm(result.failure, {});

  const { legalName, active: isActive } = result.data;
  return {
    status: 'success',
    message: `${legalName} was ${isActive ? 'activated' : 'deactivated'}.`,
    fieldErrors: {},
    values: {},
  };
}
