import { ApiClientError, ClientErrorCode } from '@tms/api-client';

/**
 * Maps an API failure to a message that is safe to render in the browser.
 * Never derives text from `error.message`, which may contain internal details.
 */
export function describeApiFailure(error: unknown): string {
  if (error instanceof ApiClientError) {
    switch (error.code) {
      case ClientErrorCode.Timeout:
        return 'Request timed out.';
      case ClientErrorCode.NetworkError:
        return 'API unreachable.';
      default:
        return 'Unexpected response from the API.';
    }
  }
  return 'Unknown error.';
}
