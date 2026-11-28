import { createApiClient, type ApiClient } from '@tms/api-client';
import { loadServerEnv } from '@/lib/config/env';

let client: ApiClient | undefined;

/**
 * API client for Server Components and Route Handlers.
 * Reads the server-only `API_URL`, so the backend address is never shipped to the browser.
 *
 * Configuration is validated on first use (at request time), not at import: `next build` imports
 * this module with `NODE_ENV=production`, and the build must not depend on runtime configuration.
 * Throws `ConfigError` when `API_URL` is missing in production — call it outside any `try/catch`
 * that handles API failures, so a misconfiguration surfaces instead of looking like an outage.
 */
export function getApiClient(): ApiClient {
  client ??= createApiClient({
    baseUrl: loadServerEnv().apiUrl,
    timeoutMs: 3_000,
    fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
  });
  return client;
}
