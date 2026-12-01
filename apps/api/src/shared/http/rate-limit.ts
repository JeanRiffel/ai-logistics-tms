import rateLimit from '@fastify/rate-limit';
import { ApiErrorCode } from '@tms/shared';
import type { AppInstance } from './types.js';

export interface RateLimitOptions {
  max: number;
  windowSeconds: number;
}

/**
 * Baseline per-client rate limit, applied to every route (opt out per route with
 * `config: { rateLimit: false }`, as `/health` does).
 *
 * Counters live in process memory, so the limit is per API instance and resets on restart. It is
 * a baseline against abuse, not a distributed quota: multiple instances need a shared store.
 * Clients are keyed by `request.ip`; configure `TRUST_PROXY` when running behind a proxy.
 */
export async function registerRateLimit(app: AppInstance, options: RateLimitOptions) {
  await app.register(rateLimit, {
    global: true,
    max: options.max,
    timeWindow: options.windowSeconds * 1000,
    // Returned as an Error so the shared error handler wraps it in the ApiErrorResponse envelope.
    errorResponseBuilder: (_request, context) => ({
      statusCode: 429,
      code: ApiErrorCode.RateLimited,
      message: `Rate limit exceeded: at most ${context.max} requests per ${options.windowSeconds}s. Retry in ${Math.ceil(context.ttl / 1000)}s.`,
    }),
  });
}
