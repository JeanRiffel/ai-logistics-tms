import { requirePermission } from '../../shared/application/authorization.js';
import type { CallerContext } from '../../shared/application/caller-context.js';
import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Database } from '../../shared/database/database.js';
import { makeCarrierUseCases } from './application/carrier-use-cases.js';
import {
  makeIssueTrackingSecret,
  makeVerifyTrackingSignature,
  type TrackingSecretDeps,
} from './application/tracking-secret-use-cases.js';
import type { TrackingSecretRepository } from './domain/tracking-secret.repository.js';
import { createDrizzleTrackingSecretRepository } from './infrastructure/persistence/drizzle-tracking-secret.repository.js';
import { createSecretCrypto } from './infrastructure/secret-crypto.js';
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
  findCarrier(caller: CallerContext, id: string): Promise<CarrierSummary | null>;
  /** Every active carrier, ordered by legal name. */
  listActiveCarriers(caller: CallerContext): Promise<CarrierSummary[]>;
  /**
   * Whether `signature` (hex) is the HMAC of `message` with a valid tracking secret of the
   * carrier. The secret never leaves this module. Takes no caller: it is what authenticates one.
   */
  verifyTrackingSignature(carrierId: string, message: string, signature: string): Promise<boolean>;
}

export interface CarriersModuleOptions {
  db: Database;
  /** Replaces the PostgreSQL adapter. Used by tests to avoid I/O. */
  repository?: CarrierRepository;
}

export interface CarriersApiOptions extends CarriersModuleOptions {
  /** Hex key that encrypts the signing secrets. */
  trackingSecretKey: string;
  secretRepository?: TrackingSecretRepository;
}

function buildDeps(options: CarriersModuleOptions) {
  return {
    carriers: options.repository ?? createDrizzleCarrierRepository(options.db),
    newId: randomUUID,
    now: () => new Date(),
  };
}

function buildSecretDeps(options: CarriersApiOptions): TrackingSecretDeps {
  const { carriers, newId, now } = buildDeps(options);
  return {
    carriers,
    secrets: options.secretRepository ?? createDrizzleTrackingSecretRepository(options.db),
    crypto: createSecretCrypto(options.trackingSecretKey),
    newId,
    now,
  };
}

/**
 * Issues or rotates a carrier's tracking secret and returns it, once. Only for composition roots
 * (command line and seed): there is no HTTP endpoint until users are authenticated (ADR-008).
 */
export function createTrackingSecretIssuer(options: CarriersApiOptions) {
  return makeIssueTrackingSecret(buildSecretDeps(options));
}

function toSummary(carrier: Carrier): CarrierSummary {
  const { id, legalName, tradeName, cnpj, active } = carrier;
  return { id, legalName, tradeName, cnpj, active };
}

const PAGE_SIZE = 100;

export function createCarriersApi(options: CarriersApiOptions): CarriersApi {
  const { carriers } = buildDeps(options);
  return {
    verifyTrackingSignature: makeVerifyTrackingSignature(buildSecretDeps(options)),
    async findCarrier(caller, id) {
      requirePermission(caller, 'carriers:read');
      const carrier = await carriers.findById(id);
      return carrier ? toSummary(carrier) : null;
    },
    async listActiveCarriers(caller) {
      requirePermission(caller, 'carriers:read');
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
export { hmacHex } from './infrastructure/secret-crypto.js';
export type { TrackingSecretRepository } from './domain/tracking-secret.repository.js';
