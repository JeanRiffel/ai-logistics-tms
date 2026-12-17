/* eslint-disable no-console -- command-line tool: its output is the console. */
import { randomBytes } from 'node:crypto';
import { buildApp } from '../app.js';
import { createTrackingSecretIssuer } from '../modules/carriers/index.js';
import { createInMemoryIdentityRepository, createUserAdmin } from '../modules/identity/index.js';
import { systemCaller } from '../shared/application/authorization.js';
import { loadConfig } from '../shared/config/env.js';
import { createDatabaseConnection } from '../shared/database/database.js';
import { DEMO_PASSWORD, USERS } from './demo-data.js';
import { seedDemoData } from './seed-demo-data.js';

// Composition root of `pnpm db:seed`: loads the demo data set into DATABASE_URL.
async function main(): Promise<void> {
  const config = loadConfig();
  if (config.env === 'production') {
    throw new Error('The demo seed must never run in production.');
  }
  const database = createDatabaseConnection(config.database);
  // The seed signs in as a user that exists only in this process, so the database gets no account
  // until it is known to be empty.
  const identity = createInMemoryIdentityRepository();
  const seed = systemCaller('seed', ['users:manage', 'carriers:write']);
  const operator = { email: 'seed@example.com', password: randomBytes(24).toString('base64url') };
  await createUserAdmin({ db: database.db, repository: identity }).createUser(seed, {
    ...operator,
    name: 'Demo seed',
    role: 'admin',
  });
  // Requests are injected in-process, so rate limiting and API docs are irrelevant here.
  const app = await buildApp({
    config: {
      ...config,
      log: { level: 'warn', pretty: config.log.pretty },
      rateLimit: { ...config.rateLimit, enabled: false },
      openapi: { enabled: false },
    },
    database,
    adapterOverrides: { identity },
  });
  try {
    const issueSecret = createTrackingSecretIssuer({
      db: database.db,
      trackingSecretKey: config.tracking.secretKey,
    });
    const issueTrackingSecret = (carrierId: string) => issueSecret(seed, carrierId);
    const users = createUserAdmin({ db: database.db });
    const createUser = (input: Parameters<typeof users.createUser>[1]) =>
      users.createUser(seed, input);
    const summary = await seedDemoData(app, operator, issueTrackingSecret, createUser);
    console.log('Demo data loaded:', summary);
    console.log(`Demo accounts (password "${DEMO_PASSWORD}"):`);
    for (const { email, role } of USERS) console.log(`  ${email} (${role})`);
  } finally {
    await app.close();
    await database.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
