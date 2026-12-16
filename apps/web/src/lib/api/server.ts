import 'server-only';
import { createApiClient, type ApiClient } from '@tms/api-client';
import { readSessionToken } from '@/lib/auth/session';
import { loadServerEnv } from '@/lib/config/env';
import { bearerFetch } from './bearer-fetch';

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
 * The client is shared, but holds no credential: the session token is read from the current
 * request's cookie on every call, so one user's token never serves another.
 */
export function getApiClient(): ApiClient {
  client ??= createApiClient({
    baseUrl: loadServerEnv().apiUrl,
    timeoutMs: 10_000,
    fetch: bearerFetch(readSessionToken, (input, init) =>
      fetch(input, { ...init, cache: 'no-store' }),
    ),
  });
  return client;
}
