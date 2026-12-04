import { ApiClientError } from '@tms/api-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { callApi } from './load';

afterEach(() => vi.restoreAllMocks());

describe('callApi', () => {
  it('returns the data', async () => {
    await expect(callApi('x', () => Promise.resolve(1))).resolves.toEqual({ ok: true, data: 1 });
  });

  it('turns an API failure into a value and logs the original error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = new ApiClientError('gone', { status: 404, code: 'NOT_FOUND' });

    const result = await callApi('carriers.get', () => Promise.reject(error));

    expect(result).toMatchObject({ ok: false, failure: { kind: 'not_found' } });
    expect(log).toHaveBeenCalledWith('API call failed: carriers.get', error);
  });

  it('rethrows anything that is not an API failure', async () => {
    const bug = new TypeError('bug');

    await expect(callApi('x', () => Promise.reject(bug))).rejects.toBe(bug);
  });
});
