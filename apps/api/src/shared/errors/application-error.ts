/**
 * Transport-agnostic error categories. Domain and application code throw these;
 * only the HTTP layer knows how a category maps to a status code.
 */
export type ApplicationErrorKind =
  | 'validation'
  | 'not_found'
  | 'conflict'
  | 'business_rule'
  | 'unauthorized'
  | 'forbidden'
  | 'rate_limited';

export interface ApplicationErrorOptions {
  /** Specific machine-readable code, e.g. `SHIPMENT_ALREADY_DISPATCHED`. Defaults per kind. */
  code?: string;
  details?: { path: string; message: string }[];
  cause?: unknown;
}

export class ApplicationError extends Error {
  readonly code: string | undefined;
  readonly details: ApplicationErrorOptions['details'];

  constructor(
    readonly kind: ApplicationErrorKind,
    message: string,
    options: ApplicationErrorOptions = {},
  ) {
    super(message, { cause: options.cause });
    this.name = new.target.name;
    this.code = options.code;
    this.details = options.details;
  }
}

export class NotFoundError extends ApplicationError {
  constructor(resource: string, id: string, options?: ApplicationErrorOptions) {
    super('not_found', `${resource} '${id}' was not found`, options);
  }
}

export class ConflictError extends ApplicationError {
  constructor(message: string, options?: ApplicationErrorOptions) {
    super('conflict', message, options);
  }
}

export class BusinessRuleViolationError extends ApplicationError {
  constructor(message: string, options?: ApplicationErrorOptions) {
    super('business_rule', message, options);
  }
}

export class UnauthorizedError extends ApplicationError {
  constructor(message: string, options?: ApplicationErrorOptions) {
    super('unauthorized', message, options);
  }
}

export class ForbiddenError extends ApplicationError {
  constructor(message: string, options?: ApplicationErrorOptions) {
    super('forbidden', message, options);
  }
}

export class RateLimitedError extends ApplicationError {
  constructor(message: string, options?: ApplicationErrorOptions) {
    super('rate_limited', message, options);
  }
}

/**
 * The record changed between being read and being saved. Repositories throw it so a decision made
 * on stale data never overwrites another change; the caller may read again and retry.
 */
export class ConcurrentModificationError extends ConflictError {
  constructor(resource: string) {
    super(`The ${resource} was changed by another request; read it again and retry`, {
      code: 'CONCURRENT_MODIFICATION',
    });
  }
}
