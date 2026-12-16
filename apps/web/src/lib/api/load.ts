import { ApiClientError } from '@tms/api-client';
import { redirect } from 'next/navigation';
import { SIGN_IN_PATH } from '@/lib/auth/paths';
import { toApiFailure, type ApiFailure, type ApiOperation } from './public-error';

export type ApiResult<T> = { ok: true; data: T } | { ok: false; failure: ApiFailure };

/**
 * Runs an API call and turns an API failure into a value to render. Anything else (a bug, a
 * `ConfigError`, Next's `notFound()`/`redirect()`) is rethrown for the error boundary or router.
 *
 * A `401` for a session the API no longer accepts sends the user to sign in.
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
    const failure = toApiFailure(error, operation);
    // A refused sign-in is also a `401`, and is shown on the form.
    if (failure.kind === 'unauthorized' && failure.code !== 'INVALID_CREDENTIALS') {
      redirect(SIGN_IN_PATH);
    }
    return { ok: false, failure };
  }
}
