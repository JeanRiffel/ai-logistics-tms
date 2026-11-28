import type { ApiErrorDetail } from '@tms/shared';

/** Error codes produced by the client itself (not returned by the API). */
export const ClientErrorCode = {
  NetworkError: 'NETWORK_ERROR',
  Timeout: 'TIMEOUT',
  InvalidResponse: 'INVALID_RESPONSE',
  UnexpectedStatus: 'UNEXPECTED_STATUS',
} as const;

export interface ApiClientErrorOptions {
  /** HTTP status, or `0` when no response was received. */
  status: number;
  code: string;
  details?: ApiErrorDetail[] | undefined;
  requestId?: string | undefined;
  cause?: unknown;
}

export class ApiClientError extends Error {
  override readonly name = 'ApiClientError';
  readonly status: number;
  readonly code: string;
  readonly details: ApiErrorDetail[] | undefined;
  readonly requestId: string | undefined;

  constructor(message: string, options: ApiClientErrorOptions) {
    super(message, { cause: options.cause });
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
    this.requestId = options.requestId;
  }
}
