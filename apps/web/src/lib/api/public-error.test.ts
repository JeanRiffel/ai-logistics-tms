import { ApiClientError, ClientErrorCode } from '@tms/api-client';
import { describe, expect, it } from 'vitest';
import { describeApiFailure } from './public-error';

const leaky = 'Network error calling http://user:secret@api.internal:3333/health';

describe('describeApiFailure', () => {
  it.each([
    [ClientErrorCode.NetworkError, 'API unreachable.'],
    [ClientErrorCode.Timeout, 'Request timed out.'],
    [ClientErrorCode.InvalidResponse, 'Unexpected response from the API.'],
  ])('maps %s to a generic message', (code, expected) => {
    const error = new ApiClientError(leaky, { status: 0, code });
    expect(describeApiFailure(error)).toBe(expected);
  });

  it('never includes the error message', () => {
    const error = new ApiClientError(leaky, { status: 0, code: ClientErrorCode.NetworkError });
    expect(describeApiFailure(error)).not.toMatch(/api\.internal|3333|secret/);
  });

  it('handles non-client errors', () => {
    expect(describeApiFailure(new Error(leaky))).toBe('Unknown error.');
  });
});
