import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { CallerContext } from '../../shared/application/caller-context.js';
import type { Database } from '../../shared/database/database.js';
import {
  makeAuthenticate,
  makeCreateUser,
  makeDeactivateUser,
  makeSetPassword,
  makeSignIn,
  makeSignOut,
  type IdentityDeps,
} from './application/identity-use-cases.js';
import type { IdentityRepository } from './domain/identity.repository.js';
import { authRoutes } from './http/auth.routes.js';
import { scryptPasswords, sessionTokens } from './infrastructure/credentials.js';
import { InMemoryIdentityRepository } from './infrastructure/persistence/in-memory-identity-repository.js';
import { createDrizzleIdentityRepository } from './infrastructure/persistence/drizzle-identity.repository.js';

export interface IdentityModuleOptions {
  db: Database;
  /** Replaces the PostgreSQL adapter. Used by tests to avoid I/O. */
  repository?: IdentityRepository;
}

/** Public API: how the HTTP edge turns a session token into a caller (ADR-009). */
export interface IdentityApi {
  authenticate(token: string): Promise<CallerContext | null>;
}

function buildDeps(options: IdentityModuleOptions): IdentityDeps {
  return {
    identity: options.repository ?? createDrizzleIdentityRepository(options.db),
    passwords: scryptPasswords,
    tokens: sessionTokens,
    newId: randomUUID,
    now: () => new Date(),
  };
}

export function createIdentityApi(options: IdentityModuleOptions): IdentityApi {
  return { authenticate: makeAuthenticate(buildDeps(options)) };
}

/** A repository that keeps nothing: for the seed's temporary user and for tests. */
export function createInMemoryIdentityRepository(): IdentityRepository {
  return new InMemoryIdentityRepository();
}

/** User management, only for composition roots (command line): no HTTP endpoint yet. */
export function createUserAdmin(options: IdentityModuleOptions) {
  const deps = buildDeps(options);
  return {
    createUser: makeCreateUser(deps),
    setPassword: makeSetPassword(deps),
    deactivateUser: makeDeactivateUser(deps),
  };
}

export type IdentityUseCases = {
  signIn: ReturnType<typeof makeSignIn>;
  signOut: ReturnType<typeof makeSignOut>;
};

/** Module entry point: wires the module's dependencies and mounts its HTTP adapter. */
export const identityModule: FastifyPluginAsyncZod<IdentityModuleOptions> = async (
  app,
  options,
) => {
  const deps = buildDeps(options);
  await app.register(authRoutes, {
    useCases: { signIn: makeSignIn(deps), signOut: makeSignOut(deps) },
  });
};

export { ROLE_PERMISSIONS, ROLES, type Role } from './domain/permissions.js';
export type { IdentityRepository } from './domain/identity.repository.js';
