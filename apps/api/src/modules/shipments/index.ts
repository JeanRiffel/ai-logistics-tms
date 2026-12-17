import { requirePermission } from '../../shared/application/authorization.js';
import type { CallerContext } from '../../shared/application/caller-context.js';
import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type {
  TransactionContext,
  TransactionRunner,
} from '../../shared/application/transaction.js';
import type { Database } from '../../shared/database/database.js';
import { createTransactionRunner } from '../../shared/database/transaction.js';
import type { CarriersApi } from '../carriers/index.js';
import type { FreightApi } from '../freight/index.js';
import type { OrdersApi } from '../orders/index.js';
import {
  makeShipmentUseCases,
  type ShipmentUseCaseDeps,
} from './application/shipment-use-cases.js';
import type { ProgressStatus, Shipment, ShipmentStatus } from './domain/shipment.js';
import type { ShipmentRepository } from './domain/shipment.repository.js';
import { shipmentsRoutes } from './http/shipments.routes.js';
import { createDrizzleShipmentRepository } from './infrastructure/persistence/drizzle-shipment.repository.js';

/** What other modules may know about a shipment. A copy, never the domain entity. */
export interface ShipmentSummary {
  id: string;
  orderId: string;
  carrierId: string;
  trackingCode: string | null;
  status: ShipmentStatus;
}

/** Public API for in-process use by other modules (Tracking, and Orders' cancellation). */
export interface ShipmentsApi {
  /**
   * Cancels the order's `created` shipment, if any, inside the transaction that cancels the order
   * (ADR-006). Throws `SHIPMENT_INVALID_TRANSITION` when the shipment is already with the carrier.
   */
  cancelForOrder(caller: CallerContext, orderId: string, tx: TransactionContext): Promise<void>;
  /** Resolves a shipment by id, or `null` when it does not exist. */
  findShipment(caller: CallerContext, id: string): Promise<ShipmentSummary | null>;
  /**
   * Moves a dispatched shipment along the carrier's progress (`in_transit`, `out_for_delivery`,
   * `delivered`, `returning`, `returned`, `lost`), at the carrier's `occurredAt`. Throws
   * `NotFoundError`, or a business rule error: `SHIPMENT_INVALID_TRANSITION` when the move is not
   * allowed from the current status, `SHIPMENT_EVENT_BEFORE_DISPATCH` when `occurredAt` precedes
   * the dispatch.
   */
  advanceShipment(
    caller: CallerContext,
    id: string,
    to: ProgressStatus,
    occurredAt: Date,
  ): Promise<void>;
  /** Resolves a shipment by the carrier's tracking code, or `null` when none matches. */
  findShipmentByTrackingCode(
    caller: CallerContext,
    carrierId: string,
    trackingCode: string,
  ): Promise<ShipmentSummary | null>;
}

export interface ShipmentsModuleOptions {
  db: Database;
  /** Other modules, consumed only through their public APIs. */
  orders: Pick<OrdersApi, 'findOrder' | 'markShipped' | 'holdForShipment'>;
  carriers: Pick<CarriersApi, 'findCarrier'>;
  freight: Pick<FreightApi, 'findQuotation'>;
  /** Replaces the PostgreSQL adapter. Used by tests to avoid I/O. */
  repository?: ShipmentRepository;
  /** Replaces the PostgreSQL transaction runner, together with `repository`. */
  runInTransaction?: TransactionRunner;
}

function buildDeps(options: ShipmentsModuleOptions): ShipmentUseCaseDeps {
  return {
    shipments: options.repository ?? createDrizzleShipmentRepository(options.db),
    orders: options.orders,
    carriers: options.carriers,
    freight: options.freight,
    runInTransaction: options.runInTransaction ?? createTransactionRunner(options.db),
    newId: randomUUID,
    now: () => new Date(),
  };
}

export function createShipmentsApi(options: ShipmentsModuleOptions): ShipmentsApi {
  const deps = buildDeps(options);
  const useCases = makeShipmentUseCases(deps);
  const summarize = (shipment: Shipment): ShipmentSummary => {
    const { id, orderId, carrierId, trackingCode, status } = shipment.snapshot();
    return { id, orderId, carrierId, trackingCode, status };
  };
  return {
    async findShipment(caller, id) {
      requirePermission(caller, 'shipments:read');
      const shipment = await deps.shipments.findById(id);
      return shipment ? summarize(shipment) : null;
    },
    advanceShipment: (caller, id, to, occurredAt) =>
      useCases.advanceShipment(caller, { id, to, occurredAt }),
    cancelForOrder: useCases.cancelShipmentOfOrder,
    async findShipmentByTrackingCode(caller, carrierId, trackingCode) {
      requirePermission(caller, 'shipments:read');
      const shipment = await deps.shipments.findByTrackingCode(carrierId, trackingCode);
      return shipment ? summarize(shipment) : null;
    },
  };
}

/** Module entry point: wires the module's dependencies and mounts its HTTP adapter. */
export const shipmentsModule: FastifyPluginAsyncZod<ShipmentsModuleOptions> = async (
  app,
  options,
) => {
  await app.register(shipmentsRoutes, { useCases: makeShipmentUseCases(buildDeps(options)) });
};

export type { ProgressStatus } from './domain/shipment.js';
export type { ShipmentRepository } from './domain/shipment.repository.js';
