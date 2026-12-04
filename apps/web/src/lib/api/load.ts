import { ApiClientError } from '@tms/api-client';
import { toApiFailure, type ApiFailure, type ApiOperation } from './public-error';

export type ApiResult<T> = { ok: true; data: T } | { ok: false; failure: ApiFailure };

/**
 * Runs an API call and turns an API failure into a value to render. Anything else (a bug, a
 * `ConfigError`, Next's `notFound()`/`redirect()`) is rethrown for the error boundary or router.
 *
 * `context` names the call in the server log, where the full error stays.
 */
export async function callApi<T>(
  context: string,
  call: () => Promise<T>,
  operation: ApiOperation = 'read',
): Promise<ApiResult<T>> {
  try {
    return { ok: true, data: await call() };
  } catch (error) {
    if (!(error instanceof ApiClientError)) throw error;
    console.error(`API call failed: ${context}`, error);
    return { ok: false, failure: toApiFailure(error, operation) };
  }
}
