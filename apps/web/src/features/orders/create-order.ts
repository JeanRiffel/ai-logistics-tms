import type { ApiClient } from '@tms/api-client';
import { CreateOrderRequestSchema, ORDER_LIMITS } from '@tms/shared';
import { callApi } from '@/lib/api/load';
import { formatBrl } from '@/lib/format';
import { failedForm, invalidForm, validateForm, type FormState } from '@/lib/forms/form-state';
import { parseCents, parseWholeNumber, stripPunctuation } from '@/lib/parse';

export type CreateOrderResult = { ok: true; orderId: string } | { ok: false; state: FormState };

/** The logic of the order form, apart from Next.js so it can be tested. */
export async function createOrder(
  api: Pick<ApiClient, 'orders'>,
  formData: FormData,
): Promise<CreateOrderResult> {
  const values: Record<string, string> = {};
  for (const [name, value] of formData) {
    // Next.js adds its own `$ACTION_…` entries.
    if (typeof value === 'string' && !name.startsWith('$')) values[name] = value;
  }

  const { payload, formatErrors } = toRequest(values);
  const input = validateForm(CreateOrderRequestSchema, payload);
  if (!input.ok) {
    // What could not even be read gets a clearer message than the contract's.
    const fieldErrors = { ...input.fieldErrors };
    for (const [field, message] of Object.entries(formatErrors)) {
      if (field in fieldErrors) fieldErrors[field] = message;
    }
    return { ok: false, state: invalidForm(fieldErrors, values, input.formError) };
  }

  const result = await callApi('orders.create', () => api.orders.create(input.data), 'write');
  if (!result.ok) return { ok: false, state: failedForm(result.failure, values) };

  return { ok: true, orderId: result.data.id };
}

/**
 * Form fields are named after their path in the request (`recipient.name`, `items.0.sku`), so
 * errors from the contract and from the API land on them. Blank optional fields are omitted.
 */
function toRequest(values: Record<string, string>) {
  const formatErrors: Record<string, string> = {};
  const text = (name: string) => values[name] ?? '';
  const optional = (name: string) => text(name).trim() || undefined;

  const wholeNumber = (name: string) => {
    if (!optional(name)) return undefined;
    const value = parseWholeNumber(text(name));
    if (Number.isNaN(value)) formatErrors[name] = 'Enter a whole number.';
    return value;
  };
  const money = (name: string) => {
    if (!optional(name)) return undefined;
    const cents = parseCents(text(name));
    if (Number.isNaN(cents)) formatErrors[name] = 'Enter an amount such as 1.234,56.';
    else if (cents > ORDER_LIMITS.cents) {
      formatErrors[name] = `Enter at most ${formatBrl(ORDER_LIMITS.cents)}.`;
    }
    return cents;
  };

  const payload = {
    source: text('source'),
    externalReference: text('externalReference'),
    recipient: {
      name: text('recipient.name'),
      document: stripPunctuation(text('recipient.document')),
      email: optional('recipient.email'),
      phone: optional('recipient.phone'),
    },
    deliveryAddress: {
      street: text('deliveryAddress.street'),
      number: text('deliveryAddress.number'),
      complement: optional('deliveryAddress.complement'),
      district: text('deliveryAddress.district'),
      city: text('deliveryAddress.city'),
      state: text('deliveryAddress.state'),
      cep: stripPunctuation(text('deliveryAddress.cep')),
    },
    items: itemPrefixes(values).map((item) => ({
      sku: text(`${item}.sku`),
      description: text(`${item}.description`),
      quantity: wholeNumber(`${item}.quantity`),
      unitValueCents: money(`${item}.unitValueCents`),
      weightGrams: wholeNumber(`${item}.weightGrams`),
      lengthMm: wholeNumber(`${item}.lengthMm`),
      widthMm: wholeNumber(`${item}.widthMm`),
      heightMm: wholeNumber(`${item}.heightMm`),
    })),
    declaredValueCents: money('declaredValueCents'),
  };
  return { payload, formatErrors };
}

/** `items.0`, `items.1`, … for as long as the form has them. */
export function itemPrefixes(values: Record<string, string>): string[] {
  const prefixes: string[] = [];
  while (`items.${prefixes.length}.sku` in values) prefixes.push(`items.${prefixes.length}`);
  return prefixes;
}
