import type { CallerContext } from '../../shared/application/caller-context.js';
import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { NotFoundError } from '../../shared/errors/application-error.js';
import type { Database } from '../../shared/database/database.js';
import type { ShipmentsApi } from '../shipments/index.js';
import type { TrackingApi } from '../tracking/index.js';
import {
  makeOccurrenceUseCases,
  type OccurrenceUseCaseDeps,
  type OpenOccurrenceCommand,
} from './application/occurrence-use-cases.js';
import type { OccurrenceSeverity, OccurrenceStatus, OccurrenceType } from './domain/occurrence.js';
import type {
  ListOccurrencesCriteria,
  OccurrenceRepository,
} from './domain/occurrence.repository.js';
import { occurrencesRoutes } from './http/occurrences.routes.js';
import { createDrizzleOccurrenceRepository } from './infrastructure/persistence/drizzle-occurrence.repository.js';

export interface OccurrencesModuleOptions {
  db: Database;
  /** Other modules, consumed only through their public APIs. */
  shipments: Pick<ShipmentsApi, 'findShipment'>;
  tracking: Pick<TrackingApi, 'findEvent'>;
  /** Replaces the PostgreSQL adapter. Used by tests to avoid I/O. */
  repository?: OccurrenceRepository;
}

/** What other modules may know about an occurrence. A copy, never the domain entity. */
export interface OccurrenceSummary {
  id: string;
  shipmentId: string;
  type: OccurrenceType;
  severity: OccurrenceSeverity;
  status: OccurrenceStatus;
  assignee: string | null;
}

/** Public API for in-process use by other modules (the AI assistant, detection rules). */
export interface OccurrencesApi {
  /** Resolves an occurrence by id, or `null` when it does not exist. */
  findOccurrence(caller: CallerContext, id: string): Promise<OccurrenceSummary | null>;
  /**
   * Opens an occurrence through the same use case as the HTTP API. Throws `NotFoundError`,
   * a validation error, or `ConflictError` (`OCCURRENCE_ALREADY_OPEN`).
   */
  openOccurrence(caller: CallerContext, command: OpenOccurrenceCommand): Promise<OccurrenceSummary>;
  /** Newest first, same filters and paging as the HTTP list. */
  listOccurrences(
    caller: CallerContext,
    criteria: ListOccurrencesCriteria,
  ): Promise<{ items: OccurrenceSummary[]; total: number }>;
}

function buildDeps(options: OccurrencesModuleOptions): OccurrenceUseCaseDeps {
  return {
    occurrences: options.repository ?? createDrizzleOccurrenceRepository(options.db),
    shipments: options.shipments,
    tracking: options.tracking,
    newId: randomUUID,
    now: () => new Date(),
  };
}

export function createOccurrencesApi(options: OccurrencesModuleOptions): OccurrencesApi {
  const useCases = makeOccurrenceUseCases(buildDeps(options));
  const summarize = (
    snapshot: ReturnType<Awaited<ReturnType<typeof useCases.getOccurrence>>['snapshot']>,
  ): OccurrenceSummary => {
    const { id, shipmentId, type, severity, status, assignee } = snapshot;
    return { id, shipmentId, type, severity, status, assignee };
  };
  return {
    async findOccurrence(caller, id) {
      try {
        return summarize((await useCases.getOccurrence(caller, id)).snapshot());
      } catch (error) {
        if (error instanceof NotFoundError) return null;
        throw error;
      }
    },
    async openOccurrence(caller, command) {
      return summarize((await useCases.openOccurrence(caller, command)).snapshot());
    },
    async listOccurrences(caller, criteria) {
      const page = await useCases.listOccurrences(caller, criteria);
      return { total: page.total, items: page.items.map((item) => summarize(item.snapshot())) };
    },
  };
}

/** Module entry point: wires the module's dependencies and mounts its HTTP adapter. */
export const occurrencesModule: FastifyPluginAsyncZod<OccurrencesModuleOptions> = async (
  app,
  options,
) => {
  await app.register(occurrencesRoutes, { useCases: makeOccurrenceUseCases(buildDeps(options)) });
};

export type {
  ListOccurrencesCriteria,
  OccurrenceRepository,
} from './domain/occurrence.repository.js';
