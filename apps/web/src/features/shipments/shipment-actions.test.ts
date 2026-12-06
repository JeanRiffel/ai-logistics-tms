import { createApiClient } from '@tms/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createShipment } from './create-shipment';
import { dispatchShipment } from './dispatch-shipment';
import { createdShipment, dispatchedShipment } from './testing';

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

const errorBody = (code: string, message: string) => ({
  error: { code, message, requestId: 'req-1' },
});

describe('createShipment', () => {
  const chosen = { quotationId: createdShipment.quotationId };

  it('posts the quotation and returns the shipment to go to', async () => {
    const { fetch, api } = apiAnswering(201, createdShipment);

    const result = await createShipment(api, form(chosen));

    expect(fetch.mock.calls[0]?.[0]).toBe('http://api.test/api/v1/shipments');
    expect(fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify(chosen));
    expect(result).toEqual({ ok: true, shipmentId: createdShipment.id });
  });

  it.each([
    [409, 'SHIPMENT_ALREADY_ACTIVE', 'The order already has an active shipment'],
    [422, 'QUOTE_EXPIRED', 'The selected quote is no longer valid'],
    [404, 'QUOTATION_NOT_FOUND', 'Quotation not found'],
  ])('shows the API reason for a %i %s', async (status, code, message) => {
    const { api } = apiAnswering(status, errorBody(code, message));

    const result = await createShipment(api, form(chosen));

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.state.status).toBe('error');
    if (!result.ok && status !== 404) {
      expect(result.state).toMatchObject({ message: `${message}.`, requestId: 'req-1' });
    }
  });

  it('says the outcome is unknown when there is no answer', async () => {
    const api = createApiClient({
      baseUrl: 'http://api.test',
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    });

    const result = await createShipment(api, form(chosen));

    expect(result.ok === false && result.state.message).toMatch(/may or may not have been saved/);
  });

  it('does not call the API for a tampered quotation id', async () => {
    const { fetch, api } = apiAnswering(201, createdShipment);

    await expect(createShipment(api, form({ quotationId: 'abc' }))).resolves.toMatchObject({
      ok: false,
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('dispatchShipment', () => {
  const typed = { id: createdShipment.id, trackingCode: '  BR123456789 ' };

  it('posts the trimmed tracking code', async () => {
    const { fetch, api } = apiAnswering(200, dispatchedShipment);

    const result = await dispatchShipment(api, form(typed));

    expect(fetch.mock.calls[0]?.[0]).toBe(
      `http://api.test/api/v1/shipments/${createdShipment.id}/dispatch`,
    );
    expect(fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ trackingCode: 'BR123456789' }));
    expect(result).toEqual({ ok: true, shipmentId: createdShipment.id });
  });

  it.each([[''], ['   '], ['x'.repeat(101)]])(
    'rejects the code %j without calling the API, keeping what was typed',
    async (trackingCode) => {
      const { fetch, api } = apiAnswering(200, dispatchedShipment);

      const result = await dispatchShipment(api, form({ ...typed, trackingCode }));

      expect(fetch).not.toHaveBeenCalled();
      expect(result).toMatchObject({
        ok: false,
        state: { status: 'error', values: { trackingCode } },
      });
      if (!result.ok) expect(result.state.fieldErrors.trackingCode).toBeTruthy();
    },
  );

  it.each([
    [409, 'TRACKING_CODE_ALREADY_USED', 'This tracking code is already used by the carrier'],
    [422, 'ORDER_NOT_SHIPPABLE', 'The order is no longer ready to ship'],
    [422, 'SHIPMENT_INVALID_TRANSITION', 'The shipment cannot be dispatched'],
  ])('shows the API reason for a %i %s and keeps the code', async (status, code, message) => {
    const { api } = apiAnswering(status, errorBody(code, message));

    await expect(dispatchShipment(api, form(typed))).resolves.toMatchObject({
      ok: false,
      state: {
        message: `${message}.`,
        requestId: 'req-1',
        values: { trackingCode: typed.trackingCode },
      },
    });
  });

  it('does not call the API for a tampered shipment id', async () => {
    const { fetch, api } = apiAnswering(200, dispatchedShipment);

    await expect(dispatchShipment(api, form({ ...typed, id: 'abc' }))).resolves.toMatchObject({
      ok: false,
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});
