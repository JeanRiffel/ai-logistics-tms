import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import { vi } from 'vitest';
import { buildApp } from '../app.js';
import type { AppDependencies } from '../app-dependencies.js';
import { createInMemoryIdentityRepository, createUserAdmin } from '../modules/identity/index.js';
import { loadConfig } from '../shared/config/env.js';
import { CALLER } from './callers.js';
import type { Database, DatabaseConnection } from '../shared/database/database.js';

export interface FakeDatabase extends DatabaseConnection {
  ping: ReturnType<typeof vi.fn<() => Promise<void>>>;
}

/** In-memory stand-in for the database connection. Tests that need real SQL use a real database. */
export function createFakeDatabase(): FakeDatabase {
  return {
    db: {} as Database,
    ping: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    close: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
  };
}

export async function buildTestApp(
  database: DatabaseConnection = createFakeDatabase(),
  env: NodeJS.ProcessEnv = {},
  adapterOverrides: AppDependencies['adapterOverrides'] = {},
) {
  const config = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'postgres://test:test@localhost:5432/test',
    // Let tests run with NODE_ENV=production, which requires both. No test connects with it.
    DATABASE_SSL: 'require',
    TRACKING_SECRET_KEY: '11'.repeat(32),
    APP_VERSION: '1.2.3-test',
    ...env,
  });
  return buildApp({ config, database, adapterOverrides });
}

const TEST_USER = { email: 'tester@example.com', password: 'a test-only password' };

/**
 * `buildTestApp` with a user signed in: `inject` sends the session unless the request brings its
 * own `authorization`. The user and session live in memory, whatever the database is.
 */
export async function buildSignedInTestApp(
  database: DatabaseConnection = createFakeDatabase(),
  env: NodeJS.ProcessEnv = {},
  adapterOverrides: AppDependencies['adapterOverrides'] = {},
) {
  const identity = createInMemoryIdentityRepository();
  await createUserAdmin({ db: database.db, repository: identity }).createUser(CALLER, {
    ...TEST_USER,
    name: 'Tester',
    role: 'admin',
  });
  const app = await buildTestApp(database, env, { ...adapterOverrides, identity });

  const inject = app.inject.bind(app) as (
    options: InjectOptions,
  ) => Promise<LightMyRequestResponse>;
  // Signed in on the first request: injecting makes the app ready, and tests add routes before it.
  let session: Promise<string> | undefined;
  const signIn = async () => {
    const response = await inject({
      method: 'POST',
      url: '/api/v1/auth/sessions',
      payload: TEST_USER,
    });
    return `Bearer ${response.json<{ token: string }>().token}`;
  };
  app.inject = (async (options: string | InjectOptions) => {
    const request = typeof options === 'string' ? { url: options } : options;
    const authorization = await (session ??= signIn());
    return inject({ ...request, headers: { authorization, ...request.headers } });
  }) as typeof app.inject;
  return app;
}
