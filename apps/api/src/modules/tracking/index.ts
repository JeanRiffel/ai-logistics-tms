import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Database } from '../../shared/database/database.js';
import type { CarriersApi } from '../carriers/index.js';
import type { ShipmentsApi } from '../shipments/index.js';
import {
  makeTrackingUseCases,
  type TrackingUseCaseDeps,
} from './application/tracking-use-cases.js';
import type { TrackingEventRepository } from './domain/tracking-event.repository.js';
import { trackingRoutes } from './http/tracking.routes.js';
import { createDrizzleTrackingEventRepository } from './infrastructure/persistence/drizzle-tracking-event.repository.js';

export interface TrackingModuleOptions {
  db: Database;
  /** Other modules, consumed only through their public APIs. */
  shipments: Pick<ShipmentsApi, 'findShipment' | 'findShipmentByTrackingCode' | 'advanceShipment'>;
  carriers: Pick<CarriersApi, 'findCarrier'>;
  /** Replaces the PostgreSQL adapter. Used by tests to avoid I/O. */
  repository?: TrackingEventRepository;
}

function buildDeps(options: TrackingModuleOptions): TrackingUseCaseDeps {
  return {
    events: options.repository ?? createDrizzleTrackingEventRepository(options.db),
    shipments: options.shipments,
    carriers: options.carriers,
    newId: randomUUID,
    now: () => new Date(),
  };
}

/** Module entry point: wires the module's dependencies and mounts its HTTP adapter. */
export const trackingModule: FastifyPluginAsyncZod<TrackingModuleOptions> = async (
  app,
  options,
) => {
  await app.register(trackingRoutes, { useCases: makeTrackingUseCases(buildDeps(options)) });
};

export type { TrackingEventRepository } from './domain/tracking-event.repository.js';
