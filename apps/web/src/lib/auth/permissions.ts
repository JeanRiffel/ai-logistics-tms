import 'server-only';
import { cache } from 'react';
import { callApi } from '@/lib/api/load';
import { getApiClient } from '@/lib/api/server';
import { readSessionToken } from './session';

/**
 * What the signed-in user may do, asked once per request. It only decides what to offer: the API
 * refuses the rest either way. When it cannot be read, nothing is offered.
 */
export const getPermissions = cache(async (): Promise<ReadonlySet<string>> => {
  // Outside `callApi`: reading the cookie is what tells Next.js to render per request, and the
  // signal it throws while building must not be mistaken for an API failure.
  await readSessionToken();
  const api = getApiClient();
  const result = await callApi('auth.session', () => api.auth.session());
  return new Set(result.ok ? result.data.permissions : []);
});
