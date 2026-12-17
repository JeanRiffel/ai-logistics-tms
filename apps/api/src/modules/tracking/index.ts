import { requirePermission, systemCaller } from '../../shared/application/authorization.js';
import type { CallerContext } from '../../shared/application/caller-context.js';
import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Database } from '../../shared/database/database.js';
import type { CarriersApi } from '../carriers/index.js';
import type { ShipmentsApi } from '../shipments/index.js';
import {
  makeTrackingUseCases,
  type TrackingUseCaseDeps,
} from './application/tracking-use-cases.js';
import type { NormalizedStatus } from './domain/carrier-status.js';
import type { TrackingEventRepository } from './domain/tracking-event.repository.js';
import { trackingRoutes } from './http/tracking.routes.js';
import { createDrizzleTrackingEventRepository } from './infrastructure/persistence/drizzle-tracking-event.repository.js';

export interface TrackingModuleOptions {
  db: Database;
  /** Other modules, consumed only through their public APIs. */
  shipments: Pick<ShipmentsApi, 'findShipment' | 'findShipmentByTrackingCode' | 'advanceShipment'>;
  carriers: Pick<CarriersApi, 'findCarrier' | 'verifyTrackingSignature'>;
  unmatchedLimit: number;
  unmatchedRetentionDays: number;
  /** Purges old unmatched events on start and hourly. Off in tests. */
  schedulePurge?: boolean;
  /** Replaces the PostgreSQL adapter. Used by tests to avoid I/O. */
  repository?: TrackingEventRepository;
}

/** What other modules may know about a tracking event. A copy, never the domain entity. */
export interface TrackingEventSummary {
  id: string;
  /** `null` for an unmatched event. */
  shipmentId: string | null;
  carrierStatus: string;
  normalizedStatus: NormalizedStatus;
  occurredAt: Date;
}

/** One entry of a shipment's timeline: the summary plus where it happened. */
export interface TrackingTimelineEntry extends TrackingEventSummary {
  location: string | null;
}

/** Public API for in-process use by other modules (Occurrences, the AI assistant). */
export interface TrackingApi {
  /** Resolves a tracking event by id, or `null` when it does not exist. */
  findEvent(caller: CallerContext, id: string): Promise<TrackingEventSummary | null>;
  /**
   * The shipment's events in timeline order (oldest first; same order as the HTTP timeline).
   * Does not check that the shipment exists: callers resolve it first.
   */
  listShipmentTimeline(caller: CallerContext, shipmentId: string): Promise<TrackingTimelineEntry[]>;
}

export function createTrackingApi(
  options: Pick<TrackingModuleOptions, 'db' | 'repository'>,
): TrackingApi {
  const events = options.repository ?? createDrizzleTrackingEventRepository(options.db);
  return {
    async findEvent(caller, id) {
      requirePermission(caller, 'tracking:read');
      const event = await events.findById(id);
      if (!event) return null;
      const { shipmentId, carrierStatus, normalizedStatus, occurredAt } = event.snapshot();
      return { id, shipmentId, carrierStatus, normalizedStatus, occurredAt };
    },
    async listShipmentTimeline(caller, shipmentId) {
      requirePermission(caller, 'tracking:read');
      return (await events.listByShipment(shipmentId)).map((event) => {
        const { id, carrierStatus, normalizedStatus, occurredAt, location } = event.snapshot();
        return { id, shipmentId, carrierStatus, normalizedStatus, occurredAt, location };
      });
    },
  };
}

function buildDeps(options: TrackingModuleOptions): TrackingUseCaseDeps {
  return {
    events: options.repository ?? createDrizzleTrackingEventRepository(options.db),
    shipments: options.shipments,
    carriers: options.carriers,
    newId: randomUUID,
    now: () => new Date(),
    unmatchedLimit: options.unmatchedLimit,
    unmatchedRetentionDays: options.unmatchedRetentionDays,
  };
}

const PURGE_INTERVAL_MS = 60 * 60 * 1000;
const PURGE_CALLER = systemCaller('tracking-purge', ['tracking:write']);

/** Module entry point: wires the module's dependencies and mounts its HTTP adapter. */
export const trackingModule: FastifyPluginAsyncZod<TrackingModuleOptions> = async (
  app,
  options,
) => {
  const useCases = makeTrackingUseCases(buildDeps(options));
  await app.register(trackingRoutes, { useCases, carriers: options.carriers });

  if (options.schedulePurge) {
    const purge = () =>
      useCases
        .purgeUnmatchedEvents(PURGE_CALLER)
        .catch((error: unknown) =>
          app.log.error({ err: error }, 'Could not purge old unmatched tracking events'),
        );
    let timer: NodeJS.Timeout | undefined;
    app.addHook('onReady', async () => {
      void purge();
      timer = setInterval(() => void purge(), PURGE_INTERVAL_MS);
      timer.unref();
    });
    app.addHook('onClose', async () => clearInterval(timer));
  }
};

export type { TrackingEventRepository } from './domain/tracking-event.repository.js';
export { signTrackingRequest } from './http/carrier-signature.js';
