import type { ApiResult } from './load';

/**
 * A short-lived, in-process cache for API reads that page loads repeat, so repeated loads do not
 * spend the API's per-address rate limit, which every user of the web app shares. Only the
 * dashboard counts use it.
 *
 * - Only successful results are kept: a failure is read again on the next load.
 * - Concurrent callers of the same key share one read.
 * - Every write the web app sends through its API client clears it (`clearingCacheOnWrite`), so a
 *   change made here shows on the next load. A change made elsewhere (another API caller, such as
 *   a carrier posting a tracking event) shows once the entry expires.
 */

interface Entry {
  expiresAt: number;
  result: Promise<ApiResult<unknown>>;
}

const entries = new Map<string, Entry>();

export function cachedRead<T>(
  key: string,
  ttlMs: number,
  read: () => Promise<ApiResult<T>>,
): Promise<ApiResult<T>> {
  const now = Date.now();
  const cached = entries.get(key);
  if (cached && cached.expiresAt > now) return cached.result as Promise<ApiResult<T>>;

  const result = read();
  const entry: Entry = { expiresAt: now + ttlMs, result };
  entries.set(key, entry);
  const forget = () => {
    if (entries.get(key) === entry) entries.delete(key);
  };
  result.then((outcome) => outcome.ok || forget(), forget);
  return result;
}

export function clearCachedReads(): void {
  entries.clear();
}

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Wraps the API client's `fetch` so that any request that may change data clears the cache once
 * it is answered, whatever the answer: a refused write may still have changed something.
 */
export function clearingCacheOnWrite(fetchImpl: typeof fetch): typeof fetch {
  return async (input, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    if (READ_METHODS.has(method)) return fetchImpl(input, init);
    try {
      return await fetchImpl(input, init);
    } finally {
      clearCachedReads();
    }
  };
}
