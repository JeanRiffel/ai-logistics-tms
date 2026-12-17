import type { AppDependencies } from '../app-dependencies.js';
import type { Authenticate } from '../shared/http/authentication.js';
import type { AppInstance } from '../shared/http/types.js';
import { carriersModule, createCarriersApi } from './carriers/index.js';
import { createFreightApi, freightModule } from './freight/index.js';
import { createIdentityApi, identityModule } from './identity/index.js';
import { healthModule } from './health/index.js';
import { createOrdersApi, ordersModule } from './orders/index.js';
import { occurrencesModule } from './occurrences/index.js';
import { createShipmentsApi, shipmentsModule } from './shipments/index.js';
import { createTrackingApi, trackingModule } from './tracking/index.js';

/** Versioned prefix for business APIs. Operational endpoints (health, docs) stay unversioned. */
export const API_PREFIX = '/api/v1';

/** How the HTTP edge resolves a session token, provided by the Identity module. */
export function createAuthenticator(deps: AppDependencies): Authenticate {
  const repository = deps.adapterOverrides?.identity;
  return createIdentityApi({ db: deps.database.db, ...(repository && { repository }) })
    .authenticate;
}

/**
 * Module registry — the only place that knows which modules make up the application.
 * Each module receives exactly the dependencies it needs, nothing more.
 */
export async function registerModules(app: AppInstance, deps: AppDependencies): Promise<void> {
  await app.register(healthModule, {
    database: deps.database,
    version: deps.config.version,
    exposeDetails: deps.config.env !== 'production',
  });

  const db = deps.database.db;
  const overrides = deps.adapterOverrides;

  // Modules consume each other only through these public APIs, never through internals.
  const ordersApi = createOrdersApi({
    db,
    ...(overrides?.orders && { repository: overrides.orders }),
  });
  const carriersApi = createCarriersApi({
    db,
    trackingSecretKey: deps.config.tracking.secretKey,
    ...(overrides?.carriers && { repository: overrides.carriers }),
    ...(overrides?.trackingSecrets && { secretRepository: overrides.trackingSecrets }),
  });
  const freightApi = createFreightApi({
    db,
    ...(overrides?.freight && { repository: overrides.freight }),
  });
  const shipmentsApi = createShipmentsApi({
    db,
    orders: ordersApi,
    carriers: carriersApi,
    freight: freightApi,
    ...(overrides?.shipments && { repository: overrides.shipments }),
    ...(overrides?.runInTransaction && { runInTransaction: overrides.runInTransaction }),
  });
  const trackingApi = createTrackingApi({
    db,
    ...(overrides?.tracking && { repository: overrides.tracking }),
  });

  await app.register(
    async (api) => {
      // Business modules are mounted here as they are implemented.
      await api.register(identityModule, {
        db,
        ...(overrides?.identity && { repository: overrides.identity }),
      });
      await api.register(ordersModule, {
        db,
        // Shipments depends on Orders, never the reverse: the registry connects the two (ADR-006).
        onCancel: (caller, orderId, tx) => shipmentsApi.cancelForOrder(caller, orderId, tx),
        ...(overrides?.orders && { repository: overrides.orders }),
        ...(overrides?.runInTransaction && { runInTransaction: overrides.runInTransaction }),
      });
      await api.register(carriersModule, {
        db,
        ...(overrides?.carriers && { repository: overrides.carriers }),
      });
      await api.register(freightModule, {
        db,
        orders: ordersApi,
        carriers: carriersApi,
        ...(overrides?.freight && { repository: overrides.freight }),
      });
      await api.register(shipmentsModule, {
        db,
        orders: ordersApi,
        carriers: carriersApi,
        freight: freightApi,
        ...(overrides?.shipments && { repository: overrides.shipments }),
        ...(overrides?.runInTransaction && { runInTransaction: overrides.runInTransaction }),
      });
      await api.register(trackingModule, {
        db,
        shipments: shipmentsApi,
        carriers: carriersApi,
        unmatchedLimit: deps.config.tracking.unmatchedLimit,
        unmatchedRetentionDays: deps.config.tracking.unmatchedRetentionDays,
        schedulePurge: deps.config.env !== 'test',
        ...(overrides?.tracking && { repository: overrides.tracking }),
      });
      await api.register(occurrencesModule, {
        db,
        shipments: shipmentsApi,
        tracking: trackingApi,
        ...(overrides?.occurrences && { repository: overrides.occurrences }),
      });
    },
    { prefix: API_PREFIX },
  );
}
