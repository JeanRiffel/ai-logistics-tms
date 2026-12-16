import { createApiClient } from '@tms/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createdShipment } from '@/features/shipments/testing';
import { cancelRecord } from './cancel-record';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

function run(status: number, body: unknown, id = createdShipment.id) {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
  const api = createApiClient({ baseUrl: 'http://api.test', fetch });
  const formData = new FormData();
  formData.set('id', id);
  const result = cancelRecord(formData, 'test', (value) => api.shipments.cancel(value));
  return { fetch, result };
}

describe('cancelRecord', () => {
  it('returns the cancelled record', async () => {
    const { result } = run(200, { ...createdShipment, status: 'cancelled' });

    await expect(result).resolves.toEqual({ ok: true, id: createdShipment.id });
  });

  it.each([
    [422, 'SHIPMENT_INVALID_TRANSITION', 'A dispatched shipment cannot become cancelled'],
    [409, 'ORDER_NOT_CANCELLABLE', 'An order that is shipped cannot be cancelled'],
    [404, 'NOT_FOUND', 'Shipment was not found'],
  ])('shows a %i %s and asks for the page to be read again', async (status, code, message) => {
    const { result } = run(status, { error: { code, message, requestId: 'req-1' } });

    const outcome = await result;
    expect(outcome).toMatchObject({ ok: false, stale: true, state: { requestId: 'req-1' } });
    if (!outcome.ok && status !== 404) expect(outcome.state.message).toBe(`${message}.`);
  });

  it('warns that an unanswered cancellation may have been saved, without refreshing', async () => {
    const { result } = run(503, { error: { code: 'X', message: 'down', requestId: 'r' } });

    const outcome = await result;
    expect(outcome).toMatchObject({ ok: false, stale: false });
    if (!outcome.ok) expect(outcome.state.message).toContain('may or may not have been saved');
  });

  it('does not call the API without a valid id', async () => {
    const { fetch, result } = run(200, {}, 'nope');

    await expect(result).resolves.toMatchObject({ ok: false, stale: false });
    expect(fetch).not.toHaveBeenCalled();
  });
});
