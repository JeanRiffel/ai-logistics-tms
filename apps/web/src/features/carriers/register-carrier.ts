import type { ApiClient } from '@tms/api-client';
import { CreateCarrierRequestSchema } from '@tms/shared';
import { callApi } from '@/lib/api/load';
import {
  failedForm,
  invalidForm,
  readText,
  validateForm,
  type FormState,
} from '@/lib/forms/form-state';

/** The logic of the registration form, apart from Next.js so it can be tested. */
export async function registerCarrier(
  api: Pick<ApiClient, 'carriers'>,
  formData: FormData,
): Promise<FormState> {
  const values = {
    legalName: readText(formData, 'legalName'),
    tradeName: readText(formData, 'tradeName'),
    cnpj: readText(formData, 'cnpj'),
  };

  const input = validateForm(CreateCarrierRequestSchema, {
    legalName: values.legalName,
    tradeName: values.tradeName.trim() || undefined,
    // The usual `00.000.000/0000-00` punctuation is accepted; the contract takes digits.
    cnpj: values.cnpj.replace(/[.\-/\s]/g, ''),
  });
  if (!input.ok) return invalidForm(input.fieldErrors, values, input.formError);

  const result = await callApi('carriers.create', () => api.carriers.create(input.data), 'write');
  if (!result.ok) return failedForm(result.failure, values);

  return {
    status: 'success',
    message: `${result.data.legalName} was registered.`,
    fieldErrors: {},
    values: {},
  };
}
