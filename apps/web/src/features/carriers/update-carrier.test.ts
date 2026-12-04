import { createApiClient } from '@tms/api-client';
import type { Carrier } from '@tms/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCarrierActive, updateCarrier } from './update-carrier';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const carrier: Carrier = {
  id: '3f0c8a54-6a53-4a9b-9a1e-0d8f3f9a2b10',
  legalName: 'Acme Ltda',
  tradeName: null,
  cnpj: '11222333000181',
  active: true,
  createdAt: '2026-01-10T12:00:00.000Z',
  updatedAt: '2026-01-10T12:00:00.000Z',
};

function form(fields: Record<string, string>) {
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) formData.set(name, value);
  return formData;
}

/** The real client over a fake `fetch`, so the request and the response contract are exercised. */
function apiAnswering(status: number, body: unknown) {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
  return { fetch, api: createApiClient({ baseUrl: 'http://api.test', fetch }) };
}

const filled = { id: carrier.id, legalName: 'Acme SA', tradeName: 'Acme' };

describe('updateCarrier', () => {
  it('patches the names without touching `active`', async () => {
    const { fetch, api } = apiAnswering(200, carrier);

    const state = await updateCarrier(api, form(filled));

    expect(fetch.mock.calls[0]?.[0]).toBe(`http://api.test/api/v1/carriers/${carrier.id}`);
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({ legalName: 'Acme SA', tradeName: 'Acme' }),
    });
    expect(state).toEqual({
      status: 'success',
      message: 'Changes saved.',
      fieldErrors: {},
      values: {},
    });
  });

  it('clears a blank trade name with `null`', async () => {
    const { fetch, api } = apiAnswering(200, carrier);

    await updateCarrier(api, form({ ...filled, tradeName: '  ' }));

    expect(fetch.mock.calls[0]?.[1]?.body).toBe(
      JSON.stringify({ legalName: 'Acme SA', tradeName: null }),
    );
  });

  it('rejects a blank legal name without calling the API and keeps what was typed', async () => {
    const { fetch, api } = apiAnswering(200, carrier);

    const state = await updateCarrier(api, form({ ...filled, legalName: ' ' }));

    expect(fetch).not.toHaveBeenCalled();
    expect(state).toMatchObject({
      status: 'error',
      fieldErrors: { legalName: 'This field is required.' },
      values: { legalName: ' ', tradeName: 'Acme' },
    });
  });

  it('does not call the API for a tampered id', async () => {
    const { fetch, api } = apiAnswering(200, carrier);

    await expect(updateCarrier(api, form({ ...filled, id: '../health' }))).resolves.toMatchObject({
      status: 'error',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reports an API failure and keeps what was typed', async () => {
    const { api } = apiAnswering(409, {
      error: {
        code: 'CONCURRENT_MODIFICATION',
        message: 'The carrier was changed by someone else',
        requestId: 'req-1',
      },
    });

    await expect(updateCarrier(api, form(filled))).resolves.toMatchObject({
      status: 'error',
      message: 'The carrier was changed by someone else.',
      requestId: 'req-1',
      values: { legalName: 'Acme SA', tradeName: 'Acme' },
    });
  });
});

describe('setCarrierActive', () => {
  it.each([
    ['false', false, 'Acme Ltda was deactivated.'],
    ['true', true, 'Acme Ltda was activated.'],
  ])('sends only `active: %s`', async (value, active, message) => {
    const { fetch, api } = apiAnswering(200, { ...carrier, active });

    const state = await setCarrierActive(api, form({ id: carrier.id, active: value }));

    expect(fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ active }));
    expect(state).toMatchObject({ status: 'success', message });
  });

  it.each([
    { id: carrier.id, active: 'maybe' },
    { id: 'abc', active: 'true' },
  ])('does not call the API for %o', async (fields) => {
    const { fetch, api } = apiAnswering(200, carrier);

    await expect(setCarrierActive(api, form(fields))).resolves.toMatchObject({ status: 'error' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('warns that the outcome is unknown when no answer arrives', async () => {
    const api = createApiClient({
      baseUrl: 'http://api.test',
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    });

    const state = await setCarrierActive(api, form({ id: carrier.id, active: 'false' }));

    expect(state.message).toMatch(/may or may not have been saved/);
  });
});
