import { ApiClientError } from '@tms/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiResult } from './load';
import { toApiFailure } from './public-error';
import { cachedRead, clearCachedReads, clearingCacheOnWrite } from './read-cache';

const TTL = 15_000;
const ok = (data: number): ApiResult<number> => ({ ok: true, data });
const failed: ApiResult<number> = {
  ok: false,
  failure: toApiFailure(
    new ApiClientError('Too many requests', { status: 429, code: 'RATE_LIMITED' }),
    'read',
  ),
};

beforeEach(() => {
  vi.useFakeTimers();
  clearCachedReads();
});
afterEach(() => vi.useRealTimers());

describe('cachedRead', () => {
  it('reuses a successful result until it expires, then reads again', async () => {
    const read = vi.fn().mockResolvedValueOnce(ok(1)).mockResolvedValueOnce(ok(2));

    expect(await cachedRead('counts', TTL, read)).toEqual(ok(1));
    vi.advanceTimersByTime(TTL - 1);
    expect(await cachedRead('counts', TTL, read)).toEqual(ok(1));
    expect(read).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    expect(await cachedRead('counts', TTL, read)).toEqual(ok(2));
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('shares one read between concurrent callers', async () => {
    const read = vi.fn().mockResolvedValue(ok(1));

    const results = await Promise.all([
      cachedRead('counts', TTL, read),
      cachedRead('counts', TTL, read),
      cachedRead('counts', TTL, read),
    ]);

    expect(results).toEqual([ok(1), ok(1), ok(1)]);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('keeps separate keys apart', async () => {
    await cachedRead('orders', TTL, () => Promise.resolve(ok(1)));

    expect(await cachedRead('shipments', TTL, () => Promise.resolve(ok(2)))).toEqual(ok(2));
  });

  it('does not keep a failure or an error', async () => {
    const read = vi
      .fn()
      .mockResolvedValueOnce(failed)
      .mockRejectedValueOnce(new Error('bug'))
      .mockResolvedValueOnce(ok(3));

    expect(await cachedRead('counts', TTL, read)).toEqual(failed);
    await expect(cachedRead('counts', TTL, read)).rejects.toThrow('bug');
    expect(await cachedRead('counts', TTL, read)).toEqual(ok(3));
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('reads again after the cache is cleared', async () => {
    const read = vi.fn().mockResolvedValueOnce(ok(1)).mockResolvedValueOnce(ok(2));

    await cachedRead('counts', TTL, read);
    clearCachedReads();

    expect(await cachedRead('counts', TTL, read)).toEqual(ok(2));
  });
});

describe('clearingCacheOnWrite', () => {
  async function cacheSomething() {
    await cachedRead('counts', TTL, () => Promise.resolve(ok(1)));
  }
  const isCached = async () => {
    const read = vi.fn().mockResolvedValue(ok(2));
    await cachedRead('counts', TTL, read);
    return read.mock.calls.length === 0;
  };

  it.each(['GET', 'HEAD', undefined])('keeps the cache on a %s request', async (method) => {
    const fetch = clearingCacheOnWrite(() => Promise.resolve(new Response('{}')));
    await cacheSomething();

    await fetch('http://api.test/api/v1/orders', method ? { method } : undefined);

    expect(await isCached()).toBe(true);
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('clears the cache after a %s', async (method) => {
    const fetch = clearingCacheOnWrite(() => Promise.resolve(new Response('{}', { status: 201 })));
    await cacheSomething();

    const response = await fetch('http://api.test/api/v1/orders', { method });

    expect(response.status).toBe(201);
    expect(await isCached()).toBe(false);
  });

  it('clears the cache when a write fails', async () => {
    const fetch = clearingCacheOnWrite(() => Promise.reject(new TypeError('network down')));
    await cacheSomething();

    await expect(fetch('http://api.test/api/v1/orders', { method: 'POST' })).rejects.toThrow(
      'network down',
    );
    expect(await isCached()).toBe(false);
  });
});
