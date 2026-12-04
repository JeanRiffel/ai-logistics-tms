import { createApiClient } from '@tms/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOrder } from './create-order';
import { filledOrder, orderResponse } from './testing';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

function form(fields: Record<string, string>) {
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) formData.set(name, value);
  return formData;
}

function apiAnswering(status: number, body: unknown) {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
  return { fetch, api: createApiClient({ baseUrl: 'http://api.test', fetch }) };
}

const sentBody = (fetch: ReturnType<typeof apiAnswering>['fetch']) =>
  JSON.parse(fetch.mock.calls[0]?.[1]?.body as string);

describe('createOrder', () => {
  it('turns the typed form into the contract payload', async () => {
    const { fetch, api } = apiAnswering(201, orderResponse);

    const result = await createOrder(api, form({ ...filledOrder, $ACTION_ID_x: '' }));

    expect(result).toEqual({ ok: true, orderId: orderResponse.id });
    expect(sentBody(fetch)).toEqual({
      source: 'manual',
      externalReference: 'PED-1',
      recipient: { name: 'Cliente Demo', document: '12345678909' },
      deliveryAddress: {
        street: 'Rua Exemplo',
        number: '10',
        district: 'Centro',
        city: 'Sao Paulo',
        state: 'SP',
        cep: '01310100',
      },
      items: [
        {
          sku: 'BOOK-01',
          description: 'Livro',
          quantity: 2,
          unitValueCents: 6990,
          weightGrams: 450,
          lengthMm: 230,
          widthMm: 160,
          heightMm: 40,
        },
      ],
      declaredValueCents: 139_80,
    });
  });

  it('omits the measures of an item left without them, and sends every item', async () => {
    const { fetch, api } = apiAnswering(201, orderResponse);

    await createOrder(
      api,
      form({
        ...filledOrder,
        'items.1.sku': 'SHOE-42',
        'items.1.description': 'Tenis',
        'items.1.quantity': '1',
        'items.1.unitValueCents': '349',
        'items.1.weightGrams': '',
      }),
    );

    expect(sentBody(fetch).items[1]).toEqual({
      sku: 'SHOE-42',
      description: 'Tenis',
      quantity: 1,
      unitValueCents: 34_900,
    });
  });

  it('reports every invalid field without calling the API', async () => {
    const { fetch, api } = apiAnswering(201, orderResponse);
    const typed = {
      ...filledOrder,
      source: '',
      'recipient.document': '123',
      'recipient.email': 'nope',
      'deliveryAddress.cep': '0131',
      'deliveryAddress.state': '',
      'items.0.quantity': '1,5',
      'items.0.unitValueCents': 'abc',
      declaredValueCents: '99.999.999,00',
    };

    const result = await createOrder(api, form(typed));

    expect(fetch).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ok: false,
      state: {
        values: typed,
        fieldErrors: {
          source: 'This field is required.',
          'recipient.document': 'Must be 11 (CPF) or 14 (CNPJ) digits',
          'recipient.email': 'Invalid email address',
          'deliveryAddress.cep': 'Must be 8 digits, without punctuation',
          'deliveryAddress.state': 'This field is required.',
          'items.0.quantity': 'Enter a whole number.',
          'items.0.unitValueCents': 'Enter an amount such as 1.234,56.',
          declaredValueCents: expect.stringContaining('Enter at most'),
        },
      },
    });
  });

  it('requires weight and all dimensions together', async () => {
    const { api } = apiAnswering(201, orderResponse);

    const result = await createOrder(api, form({ ...filledOrder, 'items.0.heightMm': '' }));

    expect(result).toMatchObject({
      ok: false,
      state: {
        fieldErrors: { 'items.0': 'Send weight and all dimensions together, or none of them' },
      },
    });
  });

  it('shows a duplicate order as a form message', async () => {
    const message = 'An order with this source and external reference already exists';
    const { api } = apiAnswering(409, { error: { code: 'ORDER_ALREADY_EXISTS', message } });

    await expect(createOrder(api, form(filledOrder))).resolves.toMatchObject({
      ok: false,
      state: { message: `${message}.`, values: filledOrder },
    });
  });

  it('places API validation errors on their fields', async () => {
    const { api } = apiAnswering(400, {
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Request validation failed',
        details: [{ path: 'body.items.0.quantity', message: 'Too big' }],
      },
    });

    await expect(createOrder(api, form(filledOrder))).resolves.toMatchObject({
      ok: false,
      state: { fieldErrors: { 'items.0.quantity': 'Too big' } },
    });
  });
});
