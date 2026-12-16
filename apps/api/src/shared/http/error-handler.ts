import { ApiErrorCode, type ApiErrorDetail, type ApiErrorResponse } from '@tms/shared';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
} from 'fastify-type-provider-zod';
import { ApplicationError, type ApplicationErrorKind } from '../errors/application-error.js';

const KIND_TO_HTTP: Record<ApplicationErrorKind, { status: number; code: ApiErrorCode }> = {
  validation: { status: 400, code: ApiErrorCode.ValidationFailed },
  unauthorized: { status: 401, code: ApiErrorCode.Unauthorized },
  forbidden: { status: 403, code: ApiErrorCode.Forbidden },
  not_found: { status: 404, code: ApiErrorCode.NotFound },
  conflict: { status: 409, code: ApiErrorCode.Conflict },
  business_rule: { status: 422, code: ApiErrorCode.BusinessRuleViolation },
  rate_limited: { status: 429, code: ApiErrorCode.RateLimited },
};

function codeForStatus(status: number): ApiErrorCode {
  switch (status) {
    case 401:
      return ApiErrorCode.Unauthorized;
    case 403:
      return ApiErrorCode.Forbidden;
    case 404:
      return ApiErrorCode.NotFound;
    case 409:
      return ApiErrorCode.Conflict;
    case 415:
      return ApiErrorCode.UnsupportedMediaType;
    case 429:
      return ApiErrorCode.RateLimited;
    default:
      return ApiErrorCode.BadRequest;
  }
}

function send(
  reply: FastifyReply,
  request: FastifyRequest,
  status: number,
  body: Omit<ApiErrorResponse['error'], 'requestId'>,
) {
  const payload: ApiErrorResponse = { error: { ...body, requestId: request.id } };
  return reply.status(status).send(payload);
}

/**
 * Single place where errors become HTTP responses. Every error leaves the API in the
 * `ApiErrorResponse` envelope defined in `@tms/shared`.
 */
export function errorHandler(error: FastifyError, request: FastifyRequest, reply: FastifyReply) {
  if (hasZodFastifySchemaValidationErrors(error)) {
    const context = error.validationContext ?? 'request';
    const details: ApiErrorDetail[] = error.validation.map((issue) => ({
      path: [context, ...issue.instancePath.split('/').filter(Boolean)].join('.'),
      message: issue.message ?? 'Invalid value',
    }));
    return send(reply, request, 400, {
      code: ApiErrorCode.ValidationFailed,
      message: 'Request validation failed',
      details,
    });
  }

  if (error instanceof ApplicationError) {
    const mapping = KIND_TO_HTTP[error.kind];
    request.log.info({ err: error }, 'Request rejected by application rule');
    return send(reply, request, mapping.status, {
      code: error.code ?? mapping.code,
      message: error.message,
      ...(error.details && { details: error.details }),
    });
  }

  if (isResponseSerializationError(error)) {
    request.log.error({ err: error }, 'Response does not match its declared schema');
  } else if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
    // Framework-level client errors (malformed JSON, payload too large, ...).
    return send(reply, request, error.statusCode, {
      code: codeForStatus(error.statusCode),
      message: error.message,
    });
  } else {
    request.log.error({ err: error }, 'Unhandled error');
  }

  return send(reply, request, 500, {
    code: ApiErrorCode.InternalError,
    message: 'An unexpected error occurred',
  });
}

export function notFoundHandler(request: FastifyRequest, reply: FastifyReply) {
  // Path only: the query string may carry tokens or personal data.
  const path = request.url.split('?', 1)[0] ?? '';
  return send(reply, request, 404, {
    code: ApiErrorCode.NotFound,
    message: `Route ${request.method} ${path} not found`,
  });
}
