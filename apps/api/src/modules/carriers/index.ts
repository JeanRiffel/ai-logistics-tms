import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Database } from '../../shared/database/database.js';
import { makeCarrierUseCases } from './application/carrier-use-cases.js';
import type { Carrier } from './domain/carrier.js';
import type { CarrierRepository } from './domain/carrier.repository.js';
import { carriersRoutes } from './http/carriers.routes.js';
import { createDrizzleCarrierRepository } from './infrastructure/persistence/drizzle-carrier.repository.js';

/** What other modules may know about a carrier. A copy, never the domain entity. */
export interface CarrierSummary {
  id: string;
  legalName: string;
  tradeName: string | null;
  cnpj: string;
  active: boolean;
}

/** Public API for in-process use by other modules (Freight, Shipments, ...). */
export interface CarriersApi {
  /** Resolves a carrier by id, or `null` when it does not exist. Inactive carriers are returned. */
  findCarrier(id: string): Promise<CarrierSummary | null>;
  /** Every active carrier, ordered by legal name. */
  listActiveCarriers(): Promise<CarrierSummary[]>;
}

export interface CarriersModuleOptions {
  db: Database;
  /** Replaces the PostgreSQL adapter. Used by tests to avoid I/O. */
  repository?: CarrierRepository;
}

function buildDeps(options: CarriersModuleOptions) {
  return {
    carriers: options.repository ?? createDrizzleCarrierRepository(options.db),
    newId: randomUUID,
    now: () => new Date(),
  };
}

function toSummary(carrier: Carrier): CarrierSummary {
  const { id, legalName, tradeName, cnpj, active } = carrier;
  return { id, legalName, tradeName, cnpj, active };
}

const PAGE_SIZE = 100;

export function createCarriersApi(options: CarriersModuleOptions): CarriersApi {
  const { carriers } = buildDeps(options);
  return {
    async findCarrier(id) {
      const carrier = await carriers.findById(id);
      return carrier ? toSummary(carrier) : null;
    },
    async listActiveCarriers() {
      const summaries: CarrierSummary[] = [];
      for (let offset = 0; ; offset += PAGE_SIZE) {
        const page = await carriers.list({ active: true, limit: PAGE_SIZE, offset });
        summaries.push(...page.items.map(toSummary));
        if (offset + PAGE_SIZE >= page.total) return summaries;
      }
    },
  };
}

/** Module entry point: wires the module's dependencies and mounts its HTTP adapter. */
export const carriersModule: FastifyPluginAsyncZod<CarriersModuleOptions> = async (
  app,
  options,
) => {
  const useCases = makeCarrierUseCases(buildDeps(options));
  await app.register(carriersRoutes, { useCases });
};

export type { CarrierRepository } from './domain/carrier.repository.js';
