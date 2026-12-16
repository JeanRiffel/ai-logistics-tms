/* eslint-disable no-console -- command-line tool: its output is the console. */
import { buildApp } from '../app.js';
import { createTrackingSecretIssuer } from '../modules/carriers/index.js';
import { loadConfig } from '../shared/config/env.js';
import { createDatabaseConnection } from '../shared/database/database.js';
import { seedDemoData } from './seed-demo-data.js';

// Composition root of `pnpm db:seed`: loads the demo data set into DATABASE_URL.
async function main(): Promise<void> {
  const config = loadConfig();
  if (config.env === 'production') {
    throw new Error('The demo seed must never run in production.');
  }
  const database = createDatabaseConnection(config.database);
  // Requests are injected in-process, so rate limiting and API docs are irrelevant here.
  const app = await buildApp({
    config: {
      ...config,
      log: { level: 'warn', pretty: config.log.pretty },
      rateLimit: { ...config.rateLimit, enabled: false },
      openapi: { enabled: false },
    },
    database,
  });
  try {
    const issueTrackingSecret = createTrackingSecretIssuer({
      db: database.db,
      trackingSecretKey: config.tracking.secretKey,
    });
    console.log('Demo data loaded:', await seedDemoData(app, issueTrackingSecret));
  } finally {
    await app.close();
    await database.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
