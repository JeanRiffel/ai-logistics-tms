import type { FastifyBaseLogger } from 'fastify';

interface Closable {
  close(): Promise<unknown>;
}

/**
 * Closes resources in order (HTTP server first, then its dependencies) on SIGINT/SIGTERM.
 * A second signal, or exceeding the timeout, forces the process to exit.
 */
export function registerGracefulShutdown(
  logger: FastifyBaseLogger,
  resources: Closable[],
  timeoutMs = 10_000,
): void {
  let shuttingDown = false;

  const shutdown = async (signal: NodeJS.Signals) => {
    if (shuttingDown) {
      logger.warn({ signal }, 'Forced shutdown');
      process.exit(1);
    }
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down');

    const timer = setTimeout(() => {
      logger.error('Shutdown timed out');
      process.exit(1);
    }, timeoutMs);
    timer.unref();

    try {
      for (const resource of resources) await resource.close();
      process.exit(0);
    } catch (error) {
      logger.error({ err: error }, 'Error during shutdown');
      process.exit(1);
    }
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
