import { ClientErrorCode, createApiClient } from '@tms/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerCarrier } from './register-carrier';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

function form(fields: Record<string, string>) {
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) formData.set(name, value);
  return formData;
}

const filled = { legalName: 'Acme Ltda', tradeName: '', cnpj: '11.222.333/0001-81' };

/** The real client over a fake `fetch`, so the request and the response contract are exercised. */
function apiAnswering(status: number, body: unknown) {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
  return { fetch, api: createApiClient({ baseUrl: 'http://api.test', fetch }) };
}

const errorBody = (code: string, message: string, details?: unknown) => ({
  error: { code, message, details, requestId: 'req-1' },
});

describe('registerCarrier', () => {
  it('sends the contract payload and reports success with an empty form', async () => {
    const { fetch, api } = apiAnswering(201, {
      id: '3f0c8a54-6a53-4a9b-9a1e-0d8f3f9a2b10',
      legalName: 'Acme Ltda',
      tradeName: null,
      cnpj: '11222333000181',
      active: true,
      createdAt: '2026-01-10T12:00:00.000Z',
      updatedAt: '2026-01-10T12:00:00.000Z',
    });

    const state = await registerCarrier(api, form(filled));

    expect(fetch.mock.calls[0]?.[1]?.body).toBe(
      JSON.stringify({ legalName: 'Acme Ltda', cnpj: '11222333000181' }),
    );
    expect(state).toEqual({
      status: 'success',
      message: 'Acme Ltda was registered.',
      fieldErrors: {},
      values: {},
    });
  });

  it('rejects invalid input without calling the API and keeps what was typed', async () => {
    const { fetch, api } = apiAnswering(201, {});
    const typed = { legalName: '', tradeName: 'Acme', cnpj: '123' };

    const state = await registerCarrier(api, form(typed));

    expect(fetch).not.toHaveBeenCalled();
    expect(state).toMatchObject({ status: 'error', values: typed });
    expect(Object.keys(state.fieldErrors)).toEqual(['legalName', 'cnpj']);
  });

  it('shows the API validation error next to its field', async () => {
    const { api } = apiAnswering(
      400,
      errorBody('INVALID_CNPJ', 'Invalid CNPJ', [
        { path: 'body.cnpj', message: 'Not a valid CNPJ' },
      ]),
    );

    await expect(registerCarrier(api, form(filled))).resolves.toMatchObject({
      status: 'error',
      fieldErrors: { cnpj: 'Not a valid CNPJ' },
      requestId: 'req-1',
      values: filled,
    });
  });

  it('explains a duplicate registration', async () => {
    const { api } = apiAnswering(
      409,
      errorBody('CARRIER_CNPJ_TAKEN', 'A carrier with this CNPJ is already registered'),
    );

    await expect(registerCarrier(api, form(filled))).resolves.toMatchObject({
      status: 'error',
      message: 'A carrier with this CNPJ is already registered.',
    });
  });

  it('warns that the outcome is unknown when no answer arrives', async () => {
    const api = createApiClient({
      baseUrl: 'http://api.test',
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    });

    const state = await registerCarrier(api, form(filled));

    expect(state.message).toMatch(/may or may not have been saved/);
    expect(console.error).toHaveBeenCalledWith(
      'API call failed: carriers.create',
      expect.objectContaining({ code: ClientErrorCode.NetworkError }),
    );
  });
});
