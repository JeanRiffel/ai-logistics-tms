import { vi } from 'vitest';
import { buildApp } from '../app.js';
import type { AppDependencies } from '../app-dependencies.js';
import { loadConfig } from '../shared/config/env.js';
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
    // Let tests run with NODE_ENV=production, which requires all three. No test connects with it.
    DATABASE_SSL: 'require',
    ALLOW_UNAUTHENTICATED_API: 'true',
    TRACKING_SECRET_KEY: '11'.repeat(32),
    APP_VERSION: '1.2.3-test',
    ...env,
  });
  return buildApp({ config, database, adapterOverrides });
}
