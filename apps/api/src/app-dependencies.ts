import type { CarrierRepository, TrackingSecretRepository } from './modules/carriers/index.js';
import type { IdentityRepository } from './modules/identity/index.js';
import type { QuotationRepository } from './modules/freight/index.js';
import type { ShipmentRepository } from './modules/shipments/index.js';
import type { OccurrenceRepository } from './modules/occurrences/index.js';
import type { TrackingEventRepository } from './modules/tracking/index.js';
import type { OrderRepository } from './modules/orders/index.js';
import type { AppConfig } from './shared/config/env.js';
import type { TransactionRunner } from './shared/application/transaction.js';
import type { DatabaseConnection } from './shared/database/database.js';

/**
 * Everything the application needs from the outside world, created by the composition root
 * (`main.ts`) and injected into `buildApp()` and the module registry. Tests substitute it.
 */
export interface AppDependencies {
  config: AppConfig;
  database: DatabaseConnection;
  /** Replaces persistence adapters so tests can run a module without a database. */
  adapterOverrides?: {
    carriers?: CarrierRepository;
    identity?: IdentityRepository;
    trackingSecrets?: TrackingSecretRepository;
    orders?: OrderRepository;
    freight?: QuotationRepository;
    shipments?: ShipmentRepository;
    tracking?: TrackingEventRepository;
    occurrences?: OccurrenceRepository;
    /** Needed with in-memory repositories by anything that writes in a transaction. */
    runInTransaction?: TransactionRunner;
  };
}
