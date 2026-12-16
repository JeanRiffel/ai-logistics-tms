import 'server-only';
import { createApiClient, type ApiClient } from '@tms/api-client';
import { loadServerEnv } from '@/lib/config/env';
import { clearingCacheOnWrite } from './read-cache';

let client: ApiClient | undefined;

/**
 * The web app's only API client, for Server Components, Server Actions and Route Handlers.
 * `server-only` fails the build if a Client Component imports it, so the backend address in
 * `API_URL` is never shipped to the browser.
 *
 * Configuration is validated on first use (at request time), not at import: `next build` imports
 * this module with `NODE_ENV=production`, and the build must not depend on runtime configuration.
 * Throws `ConfigError` when `API_URL` is missing in production — call it outside any `try/catch`
 * that handles API failures, so a misconfiguration surfaces instead of looking like an outage.
 *
 * Callers get the client per use and must not keep it: once authentication exists, this is where
 * a client carrying the current user's credential will be built.
 */
export function getApiClient(): ApiClient {
  client ??= createApiClient({
    baseUrl: loadServerEnv().apiUrl,
    timeoutMs: 10_000,
    fetch: clearingCacheOnWrite((input, init) => fetch(input, { ...init, cache: 'no-store' })),
  });
  return client;
}
