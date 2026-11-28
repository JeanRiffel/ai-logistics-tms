import { buildApp } from './app.js';
import { ConfigError, loadConfig } from './shared/config/env.js';
import { createDatabaseConnection } from './shared/database/database.js';
import { registerGracefulShutdown } from './shared/lifecycle/graceful-shutdown.js';

// Composition root: create infrastructure, build the app, start listening.
async function main(): Promise<void> {
  const config = loadConfig();
  const database = createDatabaseConnection(config.database);
  const app = await buildApp({ config, database });

  registerGracefulShutdown(app.log, [app, database]);

  await app.listen({ host: config.server.host, port: config.server.port });

  database.ping().then(
    () => app.log.info('Database connection established'),
    (error: unknown) =>
      app.log.warn({ err: error }, 'Database is unreachable; /health reports degraded'),
  );
}

main().catch((error: unknown) => {
  // The logger may not exist yet (e.g. invalid configuration), so fall back to stderr.
  const message = error instanceof ConfigError ? error.message : error;
  // eslint-disable-next-line no-console
  console.error(message);
  process.exit(1);
});
