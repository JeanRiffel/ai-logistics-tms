import type { AppDependencies } from '../app-dependencies.js';
import type { AppInstance } from '../shared/http/types.js';
import { carriersModule } from './carriers/index.js';
import { healthModule } from './health/index.js';
import { ordersModule } from './orders/index.js';

/** Versioned prefix for business APIs. Operational endpoints (health, docs) stay unversioned. */
export const API_PREFIX = '/api/v1';

/**
 * Module registry — the only place that knows which modules make up the application.
 * Each module receives exactly the dependencies it needs, nothing more.
 */
export async function registerModules(app: AppInstance, deps: AppDependencies): Promise<void> {
  await app.register(healthModule, { database: deps.database, version: deps.config.version });

  await app.register(
    async (api) => {
      // Business modules are mounted here as they are implemented.
      await api.register(ordersModule, {
        db: deps.database.db,
        ...(deps.adapterOverrides?.orders && { repository: deps.adapterOverrides.orders }),
      });
      await api.register(carriersModule, {
        db: deps.database.db,
        ...(deps.adapterOverrides?.carriers && { repository: deps.adapterOverrides.carriers }),
      });
    },
    { prefix: API_PREFIX },
  );
}
