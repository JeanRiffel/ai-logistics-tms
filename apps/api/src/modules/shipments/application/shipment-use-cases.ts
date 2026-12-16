import type { Period } from '../../../shared/application/period.js';
import type {
  TransactionContext,
  TransactionRunner,
} from '../../../shared/application/transaction.js';
import {
  ConcurrentModificationError,
  NotFoundError,
} from '../../../shared/errors/application-error.js';
import type { CarriersApi } from '../../carriers/index.js';
import type { FreightApi } from '../../freight/index.js';
import type { OrdersApi } from '../../orders/index.js';
import { addBusinessDays } from '../domain/business-days.js';
import {
  orderNotShippable,
  quotationNotSelected,
  selectedQuoteExpired,
  shipmentAlreadyActive,
} from '../domain/shipment-errors.js';
import { Shipment, type ProgressStatus } from '../domain/shipment.js';
import type {
  ListShipmentsCriteria,
  ShipmentCounts,
  ShipmentPage,
  ShipmentRepository,
} from '../domain/shipment.repository.js';

export interface ShipmentUseCaseDeps {
  shipments: ShipmentRepository;
  orders: Pick<OrdersApi, 'findOrder' | 'markShipped' | 'holdForShipment'>;
  carriers: Pick<CarriersApi, 'findCarrier'>;
  freight: Pick<FreightApi, 'findQuotation'>;
  runInTransaction: TransactionRunner;
  newId: () => string;
  now: () => Date;
}

/**
 * Creates the shipment for a quotation whose quote was selected. Copies what it needs from the
 * order, quote and carrier so the shipment no longer depends on them.
 */
export function makeCreateShipment({
  shipments,
  orders,
  carriers,
  freight,
  runInTransaction,
  newId,
  now,
}: ShipmentUseCaseDeps) {
  return async (command: { quotationId: string }): Promise<Shipment> => {
    const quotation = await freight.findQuotation(command.quotationId);
    if (!quotation) throw new NotFoundError('Quotation', command.quotationId);
    const quote = quotation.selectedQuote;
    if (quotation.status !== 'selected' || !quote) throw quotationNotSelected();

    const at = now();
    if (quote.validUntil <= at) throw selectedQuoteExpired();

    const order = await orders.findOrder(quotation.orderId);
    if (!order) throw new NotFoundError('Order', quotation.orderId);
    if (order.status !== 'ready_to_ship') throw orderNotShippable(order.status);

    if (await shipments.findActiveByOrderId(order.id)) throw shipmentAlreadyActive();

    const carrier = await carriers.findCarrier(quote.carrierId);
    if (!carrier) throw new NotFoundError('Carrier', quote.carrierId);

    const { weightGrams, lengthMm, widthMm, heightMm } = quotation.request;
    const { recipient, deliveryAddress } = order;
    const shipment = Shipment.create({
      id: newId(),
      orderId: order.id,
      quotationId: quotation.id,
      quoteId: quote.quoteId,
      carrierId: carrier.id,
      carrierName: carrier.tradeName ?? carrier.legalName,
      serviceCode: quote.serviceCode,
      serviceName: quote.serviceName,
      parcel: { weightGrams, lengthMm, widthMm, heightMm },
      destination: {
        recipientName: recipient.name,
        street: deliveryAddress.street,
        number: deliveryAddress.number,
        complement: deliveryAddress.complement,
        district: deliveryAddress.district,
        city: deliveryAddress.city,
        state: deliveryAddress.state,
        cep: deliveryAddress.cep,
      },
      agreedPriceCents: quote.priceCents,
      promisedBy: addBusinessDays(at, quote.leadTimeBusinessDays),
      now: at,
    });
    // The order is held so that cancelling it cannot miss this shipment (ADR-006). The adapter also
    // reports an active shipment, which covers two requests racing past the check above.
    await runInTransaction(async (tx) => {
      await orders.holdForShipment(order.id, tx);
      await shipments.add(shipment, tx);
    });
    return shipment;
  };
}

export function makeGetShipment({ shipments }: ShipmentUseCaseDeps) {
  return async (id: string): Promise<Shipment> => {
    const shipment = await shipments.findById(id);
    if (!shipment) throw new NotFoundError('Shipment', id);
    return shipment;
  };
}

export function makeListShipments({ shipments }: ShipmentUseCaseDeps) {
  return (criteria: ListShipmentsCriteria): Promise<ShipmentPage> => shipments.list(criteria);
}

/** Shipments by status now, and how many were delivered in the period, on time or not. */
export function makeSummarizeShipments({ shipments }: Pick<ShipmentUseCaseDeps, 'shipments'>) {
  return (delivered: Period): Promise<ShipmentCounts> => shipments.summarize(delivered);
}

/**
 * Records that the carrier took the parcel. The order must still be `ready_to_ship` (it may have
 * been cancelled since the shipment was created). Saving the shipment and telling Orders the order
 * shipped happen in one transaction (ADR-005): if either fails, or the order changes meanwhile,
 * nothing is stored and the same command can be sent again. The order is held before the shipment
 * is written: everything that locks both locks the order first (ADR-006).
 */
export function makeDispatchShipment({
  shipments,
  orders,
  runInTransaction,
  now,
}: ShipmentUseCaseDeps) {
  return async (command: { id: string; trackingCode: string }): Promise<Shipment> => {
    const shipment = await shipments.findById(command.id);
    if (!shipment) throw new NotFoundError('Shipment', command.id);

    // Changes the entity only in memory, so an invalid transition is reported before the order is
    // looked at and nothing is stored unless both checks pass.
    shipment.dispatch(command.trackingCode, now());

    const order = await orders.findOrder(shipment.orderId);
    if (!order) throw new NotFoundError('Order', shipment.orderId);
    if (order.status !== 'ready_to_ship') throw orderNotShippable(order.status);

    await runInTransaction(async (tx) => {
      await orders.holdForShipment(shipment.orderId, tx);
      await shipments.save(shipment, tx);
      await orders.markShipped(shipment.orderId, tx);
    });
    return shipment;
  };
}

export function makeCancelShipment({ shipments, now }: ShipmentUseCaseDeps) {
  return async (id: string): Promise<Shipment> => {
    const shipment = await shipments.findById(id);
    if (!shipment) throw new NotFoundError('Shipment', id);
    shipment.cancel(now());
    await shipments.save(shipment);
    return shipment;
  };
}

/**
 * The order is being cancelled, in `tx`: cancels its open shipment, if any. A shipment already with
 * the carrier cannot be cancelled this way, so the transition error stops the whole cancellation.
 */
export function makeCancelShipmentOfOrder({ shipments, now }: ShipmentUseCaseDeps) {
  return async (orderId: string, tx: TransactionContext): Promise<void> => {
    const shipment = await shipments.findActiveByOrderId(orderId, tx);
    if (!shipment) return;
    shipment.cancel(now());
    await shipments.save(shipment, tx);
  };
}

/** How often a carrier-reported move is re-evaluated when the shipment changes underneath it. */
const ADVANCE_ATTEMPTS = 5;

/**
 * Applies a carrier-reported move. Unlike a person's command, it is retried on a concurrent change:
 * the event is already stored and the carrier may never resend it. Each attempt reads the shipment
 * again, so the lifecycle rules decide on current data.
 */
export function makeAdvanceShipment({ shipments, now }: ShipmentUseCaseDeps) {
  return async (command: { id: string; to: ProgressStatus; occurredAt: Date }): Promise<void> => {
    for (let attempt = 1; ; attempt++) {
      const shipment = await shipments.findById(command.id);
      if (!shipment) throw new NotFoundError('Shipment', command.id);
      shipment.advance(command.to, command.occurredAt, now());
      try {
        await shipments.save(shipment);
        return;
      } catch (error) {
        if (!(error instanceof ConcurrentModificationError) || attempt === ADVANCE_ATTEMPTS) {
          throw error;
        }
      }
    }
  };
}

export type ShipmentUseCases = {
  createShipment: ReturnType<typeof makeCreateShipment>;
  getShipment: ReturnType<typeof makeGetShipment>;
  listShipments: ReturnType<typeof makeListShipments>;
  summarizeShipments: ReturnType<typeof makeSummarizeShipments>;
  dispatchShipment: ReturnType<typeof makeDispatchShipment>;
  cancelShipment: ReturnType<typeof makeCancelShipment>;
  advanceShipment: ReturnType<typeof makeAdvanceShipment>;
  cancelShipmentOfOrder: ReturnType<typeof makeCancelShipmentOfOrder>;
};

export function makeShipmentUseCases(deps: ShipmentUseCaseDeps): ShipmentUseCases {
  return {
    createShipment: makeCreateShipment(deps),
    getShipment: makeGetShipment(deps),
    listShipments: makeListShipments(deps),
    summarizeShipments: makeSummarizeShipments(deps),
    dispatchShipment: makeDispatchShipment(deps),
    cancelShipment: makeCancelShipment(deps),
    advanceShipment: makeAdvanceShipment(deps),
    cancelShipmentOfOrder: makeCancelShipmentOfOrder(deps),
  };
}
