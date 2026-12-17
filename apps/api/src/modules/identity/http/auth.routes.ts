import {
  ApiErrorResponseSchema,
  EmptyRequestBodySchema,
  SignInRequestSchema,
  SignInResponseSchema,
  SignOutResponseSchema,
} from '@tms/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { UnauthorizedError } from '../../../shared/errors/application-error.js';
import { bearerToken } from '../../../shared/http/authentication.js';
import type { IdentityUseCases } from '../index.js';

/** Sign-in attempts per address and minute, far below the general limit, against guessing. */
export const SIGN_IN_LIMIT = 10;

export const authRoutes: FastifyPluginAsyncZod<{ useCases: IdentityUseCases }> = async (
  app,
  { useCases },
) => {
  app.post(
    '/auth/sessions',
    {
      config: { rateLimit: { max: SIGN_IN_LIMIT, timeWindow: 60_000 } },
      schema: {
        security: [],
        tags: ['Authentication'],
        summary: 'Sign in',
        description:
          'Returns a session token for `Authorization: Bearer`. An unknown email, a wrong ' +
          'password and a deactivated user get the same answer.',
        body: SignInRequestSchema,
        response: {
          201: SignInResponseSchema,
          400: ApiErrorResponseSchema,
          401: ApiErrorResponseSchema,
          429: ApiErrorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { token, expiresAt, user } = await useCases.signIn(request.body);
      const { id, email, name, role } = user;
      return reply
        .header('cache-control', 'no-store')
        .status(201)
        .send({ token, expiresAt: expiresAt.toISOString(), user: { id, email, name, role } });
    },
  );

  app.post(
    '/auth/sessions/end',
    {
      schema: {
        tags: ['Authentication'],
        summary: 'Sign out',
        description:
          'Ends the session of the `Authorization: Bearer` token. An ended session is refused ' +
          'with `401`. Send `{}` as the body.',
        body: EmptyRequestBodySchema,
        response: { 200: SignOutResponseSchema, 401: ApiErrorResponseSchema },
      },
    },
    async (request) => {
      const token = bearerToken(request.headers.authorization);
      if (!token) throw new UnauthorizedError('Missing session token');
      await useCases.signOut(token);
      return {};
    },
  );
};
