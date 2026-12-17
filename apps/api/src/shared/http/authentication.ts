import type { CallerContext } from '../application/caller-context.js';
import { UnauthorizedError } from '../errors/application-error.js';
import type { AppInstance } from './types.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set for a request with a valid session. */
    caller?: CallerContext;
  }
}

/** The signed-in caller, to hand to a use case. */
export function callerOf(request: { caller?: CallerContext | undefined }): CallerContext {
  if (!request.caller) throw new UnauthorizedError('Sign in to use this endpoint');
  return request.caller;
}

/** Turns a session token into a caller, or `null` when it stands for nobody (ADR-009). */
export type Authenticate = (token: string) => Promise<CallerContext | null>;

/**
 * Every route that answers without a session. Anything not listed here needs one, so a new route is
 * protected until someone adds it to this list.
 */
export const PUBLIC_ROUTES: ReadonlySet<string> = new Set([
  'GET /health',
  'HEAD /health',
  // Sign-in: there is no session yet.
  'POST /api/v1/auth/sessions',
  // Carriers sign each request instead (ADR-008).
  'POST /api/v1/tracking/events',
]);

const BEARER = /^Bearer ([A-Za-z0-9_-]{20,100})$/;

/** The token of an `Authorization: Bearer` header. Cookies are never read. */
export function bearerToken(authorization: string | undefined): string | undefined {
  return BEARER.exec(authorization ?? '')?.[1];
}

/**
 * Denies by default: a matched route outside `PUBLIC_ROUTES` answers `401` without a valid session.
 *
 * It runs at `preParsing`, after every `onRequest` hook, so that the rate limit (a per-route
 * `onRequest`) counts refused requests too, and before the body is read or validated.
 */
export function registerAuthentication(
  app: AppInstance,
  authenticate: Authenticate,
  options: { publicDocs: boolean },
): void {
  app.addHook('preParsing', async (request, reply) => {
    // An unknown path answers `404`: there is nothing to protect.
    if (request.is404) return;
    const url = request.routeOptions.url ?? '';
    if (PUBLIC_ROUTES.has(`${request.method} ${url}`)) return;
    if (options.publicDocs && (url === '/docs' || url.startsWith('/docs/'))) return;

    const token = bearerToken(request.headers.authorization);
    const caller = token ? await authenticate(token) : null;
    if (caller) {
      request.caller = caller;
      return;
    }

    reply.header('www-authenticate', 'Bearer');
    throw new UnauthorizedError('Sign in to use this endpoint');
  });
}
