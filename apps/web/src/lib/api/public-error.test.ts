import { ApiClientError, ClientErrorCode } from '@tms/api-client';
import { describe, expect, it } from 'vitest';
import { toApiFailure } from './public-error';

const leaky = 'Network error calling http://user:secret@api.internal:3333/health';
const internals = /api\.internal|3333|secret/;

describe('toApiFailure', () => {
  it.each([
    [ClientErrorCode.NetworkError, 'unavailable', 'API unreachable.'],
    [ClientErrorCode.Timeout, 'timeout', 'Request timed out.'],
    [ClientErrorCode.InvalidResponse, 'unexpected', 'Unexpected response from the API.'],
  ])('maps %s to a generic message', (code, kind, message) => {
    const error = new ApiClientError(leaky, { status: 0, code });
    expect(toApiFailure(error)).toMatchObject({ kind, message });
  });

  it.each([
    [400, 'VALIDATION_FAILED', 'validation'],
    [401, 'UNAUTHORIZED', 'unauthorized'],
    [403, 'FORBIDDEN', 'forbidden'],
    [404, 'NOT_FOUND', 'not_found'],
    [429, 'RATE_LIMITED', 'rate_limited'],
    [500, 'INTERNAL_ERROR', 'unexpected'],
    [503, 'SERVICE_UNAVAILABLE', 'unavailable'],
    [502, ClientErrorCode.UnexpectedStatus, 'unavailable'],
  ])('maps HTTP %i to %s without showing the API message', (status, code, kind) => {
    const error = new ApiClientError(leaky, { status, code, requestId: 'req-1' });

    const failure = toApiFailure(error);

    expect(failure).toMatchObject({ kind, code, requestId: 'req-1' });
    expect(`${failure.title} ${failure.message}`).not.toMatch(internals);
  });

  it.each([
    [409, 'DUPLICATE_CARRIER', 'conflict'],
    [422, 'ORDER_NOT_SHIPPABLE', 'business_rule'],
  ])('shows the domain message of a %i from the API', (status, code, kind) => {
    const error = new ApiClientError('The order cannot be shipped', { status, code });

    expect(toApiFailure(error, 'write')).toMatchObject({
      kind,
      message: 'The order cannot be shipped.',
    });
  });

  it('does not show a client-built message for a 409 that is not from the API', () => {
    const error = new ApiClientError(leaky, {
      status: 409,
      code: ClientErrorCode.UnexpectedStatus,
    });

    expect(toApiFailure(error).message).not.toMatch(internals);
  });

  it('says how long to wait when the API tells', () => {
    const error = new ApiClientError('x', {
      status: 429,
      code: 'RATE_LIMITED',
      retryAfterSeconds: 30,
    });

    expect(toApiFailure(error).message).toBe('Try again in 30 seconds.');
  });

  it('keys validation details of the body by field', () => {
    const error = new ApiClientError('Request validation failed', {
      status: 400,
      code: 'VALIDATION_FAILED',
      details: [
        { path: 'body.cnpj', message: 'Not a valid CNPJ' },
        { path: 'body.recipient.name', message: 'Required' },
        { path: 'querystring.limit', message: 'Too big' },
      ],
    });

    expect(toApiFailure(error).fieldErrors).toEqual({
      cnpj: 'Not a valid CNPJ',
      'recipient.name': 'Required',
    });
  });

  it.each([ClientErrorCode.Timeout, ClientErrorCode.NetworkError])(
    'warns that a write may have been applied after %s',
    (code) => {
      const error = new ApiClientError('x', { status: 0, code });

      expect(toApiFailure(error, 'write').message).toMatch(/may or may not have been saved/);
      expect(toApiFailure(error, 'read').message).not.toMatch(/saved/);
    },
  );

  it('never includes the message of an unknown error', () => {
    expect(toApiFailure(new Error(leaky))).toMatchObject({
      kind: 'unexpected',
      message: 'Unknown error.',
    });
  });
});
