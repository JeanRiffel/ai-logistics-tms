import { createApiClient } from '@tms/api-client';

/**
 * API client for Server Components and Route Handlers.
 * Reads the server-only `API_URL`, so the backend address is never shipped to the browser.
 */
export const api = createApiClient({
  baseUrl: process.env.API_URL ?? 'http://localhost:3333',
  timeoutMs: 3_000,
  fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
});
