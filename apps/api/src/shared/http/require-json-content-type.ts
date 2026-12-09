import type { FastifyRequest } from 'fastify';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** A framework-level client error; `errorHandler` turns it into the `415` envelope. */
class UnsupportedMediaTypeError extends Error {
  override readonly name = 'UnsupportedMediaTypeError';
  readonly statusCode = 415;
}

/**
 * `onRequest` hook for every route: a state-changing request must declare
 * `content-type: application/json`, even when its body is `{}`.
 *
 * A browser sends `text/plain`, form and multipart requests cross-site without a CORS preflight,
 * so without this rule any web page could make an operator's browser call a write route on a local
 * API (security review 2026-12-08, L1). `application/json` needs a preflight, which CORS refuses for
 * unknown origins. Runs before the body is parsed; unknown routes keep their `404`.
 */
export async function requireJsonContentType(request: FastifyRequest): Promise<void> {
  if (!STATE_CHANGING_METHODS.has(request.method) || request.routeOptions.url === undefined) {
    return;
  }
  const mediaType = request.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase();
  if (mediaType !== 'application/json') {
    throw new UnsupportedMediaTypeError(
      'State-changing requests must be sent with content-type: application/json',
    );
  }
}
