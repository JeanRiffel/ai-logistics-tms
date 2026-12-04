import { ApiClientError, ClientErrorCode } from '@tms/api-client';

export type ApiFailureKind =
  | 'validation'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'business_rule'
  | 'rate_limited'
  | 'unavailable'
  | 'timeout'
  | 'unexpected';

/** An API failure reduced to what may be rendered in the browser. Plain data, so serializable. */
export interface ApiFailure {
  kind: ApiFailureKind;
  title: string;
  message: string;
  /** Machine-readable code, for a screen that must react to one case. Branch on this. */
  code: string | undefined;
  /** Correlates what the user saw with the API logs. */
  requestId: string | undefined;
  /** Messages by request body field, e.g. `cnpj` or `recipient.name`. */
  fieldErrors: Record<string, string>;
}

/** `write` failures may leave it unknown whether the change was applied, and say so. */
export type ApiOperation = 'read' | 'write';

const TITLES: Record<ApiFailureKind, string> = {
  validation: 'Check the information sent',
  unauthorized: 'Sign-in required',
  forbidden: 'Not allowed',
  not_found: 'Not found',
  conflict: 'Conflict with the current data',
  business_rule: 'Operation not allowed',
  rate_limited: 'Too many requests',
  unavailable: 'Service unavailable',
  timeout: 'The request took too long',
  unexpected: 'Something went wrong',
};

const UNCONFIRMED = ' The change may or may not have been saved: check before trying again.';

/**
 * Single place where an API failure becomes text for the user.
 *
 * `error.message` is shown only for `409` and `422` answered by the API itself: those are the
 * domain rules, written for the caller (e.g. "A carrier with this CNPJ is already registered").
 * Every other message may carry technical or internal detail and is replaced.
 */
export function toApiFailure(error: unknown, operation: ApiOperation = 'read'): ApiFailure {
  if (!(error instanceof ApiClientError)) {
    return failure('unexpected', 'Unknown error.');
  }

  const kind = classify(error);
  const outcomeUnknown =
    operation === 'write' && ['unavailable', 'timeout', 'unexpected'].includes(kind);

  return {
    ...failure(kind, `${describe(kind, error)}${outcomeUnknown ? UNCONFIRMED : ''}`),
    code: error.code,
    requestId: error.requestId,
    fieldErrors: toFieldErrors(error),
  };
}

function failure(kind: ApiFailureKind, message: string): ApiFailure {
  return {
    kind,
    title: TITLES[kind],
    message,
    code: undefined,
    requestId: undefined,
    fieldErrors: {},
  };
}

function classify({ code, status }: ApiClientError): ApiFailureKind {
  if (code === ClientErrorCode.Timeout) return 'timeout';
  if (code === ClientErrorCode.NetworkError) return 'unavailable';
  if (code === ClientErrorCode.InvalidResponse) return 'unexpected';

  switch (status) {
    case 400:
      return 'validation';
    case 401:
      return 'unauthorized';
    case 403:
      return 'forbidden';
    case 404:
      return 'not_found';
    case 409:
      return 'conflict';
    case 422:
      return 'business_rule';
    case 429:
      return 'rate_limited';
    case 502:
    case 503:
    case 504:
      return 'unavailable';
    default:
      return 'unexpected';
  }
}

function describe(kind: ApiFailureKind, error: ApiClientError): string {
  switch (kind) {
    case 'validation':
      return 'Some values were not accepted. Correct them and try again.';
    case 'unauthorized':
      return 'Sign in to continue.';
    case 'forbidden':
      return 'You do not have permission to do this.';
    case 'not_found':
      return 'The record does not exist or is no longer available.';
    case 'conflict':
    case 'business_rule':
      return error.code === ClientErrorCode.UnexpectedStatus
        ? 'The operation conflicts with the current data. Reload and try again.'
        : `${error.message.replace(/\.$/, '')}.`;
    case 'rate_limited':
      return error.retryAfterSeconds === undefined
        ? 'Wait a moment and try again.'
        : `Try again in ${error.retryAfterSeconds} seconds.`;
    case 'unavailable':
      return 'API unreachable.';
    case 'timeout':
      return 'Request timed out.';
    case 'unexpected':
      return error.code === ClientErrorCode.InvalidResponse ||
        error.code === ClientErrorCode.UnexpectedStatus
        ? 'Unexpected response from the API.'
        : 'The API could not complete the request.';
  }
}

/** `body.cnpj` → `cnpj`. Problems outside the body have no form field to sit next to. */
function toFieldErrors({ details }: ApiClientError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const { path, message } of details ?? []) {
    if (path.startsWith('body.')) errors[path.slice('body.'.length)] ??= message;
  }
  return errors;
}
