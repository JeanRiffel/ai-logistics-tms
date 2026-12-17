import type { CallerContext } from '../../../shared/application/caller-context.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TransactionContext } from '../../../shared/application/transaction.js';
import { runImmediately } from '../../../testing/immediate-transaction.js';
import type { OrderSummary } from '../../orders/index.js';
import type { QuotationSummary } from '../../freight/index.js';
import type { CarrierSummary } from '../../carriers/index.js';
import type { ShipmentRepository } from '../domain/shipment.repository.js';
import { InMemoryShipmentRepository } from '../testing/in-memory-shipment-repository.js';
import {
  carrierSummary,
  CARRIER_ID,
  HOUR,
  ORDER_ID,
  orderSummary,
  quotationSummary,
  T0,
} from '../testing/shipment-fixtures.js';
import { Shipment } from '../domain/shipment.js';
import { shipmentInput } from '../testing/shipment-fixtures.js';
import { makeShipmentUseCases, makeSummarizeShipments } from './shipment-use-cases.js';
import { CALLER } from '../../../testing/callers.js';

describe('shipment use cases', () => {
  let repository: InMemoryShipmentRepository;
  let order: OrderSummary | null;
  let carrier: CarrierSummary | null;
  let quotation: QuotationSummary | null;
  let markShipped: ReturnType<
    typeof vi.fn<(caller: CallerContext, id: string, tx?: TransactionContext) => Promise<void>>
  >;
  let holdForShipment: ReturnType<
    typeof vi.fn<(caller: CallerContext, id: string, tx: TransactionContext) => Promise<void>>
  >;
  let clock: Date;
  let seq: number;

  const build = () =>
    makeShipmentUseCases({
      shipments: repository,
      orders: { findOrder: () => Promise.resolve(order), markShipped, holdForShipment },
      carriers: { findCarrier: () => Promise.resolve(carrier) },
      freight: { findQuotation: () => Promise.resolve(quotation) },
      runInTransaction: runImmediately,
      newId: () => `6f1c1d4e-0000-4000-8000-${String(++seq).padStart(12, '0')}`,
      now: () => clock,
    });

  beforeEach(() => {
    repository = new InMemoryShipmentRepository();
    order = orderSummary();
    carrier = carrierSummary();
    quotation = quotationSummary();
    markShipped = vi
      .fn<(caller: CallerContext, id: string, tx?: TransactionContext) => Promise<void>>()
      .mockResolvedValue(undefined);
    holdForShipment = vi
      .fn<(caller: CallerContext, id: string, tx: TransactionContext) => Promise<void>>()
      .mockResolvedValue(undefined);
    clock = T0;
    seq = 0;
  });

  describe('createShipment', () => {
    it('copies carrier, service, price, destination and parcel, and promises by lead time', async () => {
      const shipment = await build().createShipment(CALLER, { quotationId: quotation!.id });

      expect(shipment.snapshot()).toMatchObject({
        status: 'created',
        orderId: ORDER_ID,
        carrierId: CARRIER_ID,
        carrierName: 'Rapido',
        serviceCode: 'standard',
        agreedPriceCents: 2500,
        parcel: { weightGrams: 600, lengthMm: 200, widthMm: 100, heightMm: 100 },
        destination: { recipientName: 'Maria Silva', cep: '01310100', city: 'São Paulo' },
        promisedBy: new Date('2026-12-04T10:00:00.000Z'), // Tue + 3 business days
      });
      expect(JSON.stringify(shipment.snapshot())).not.toContain('12345678901');
    });

    it('falls back to the legal name when the carrier has no trade name', async () => {
      carrier = carrierSummary({ tradeName: null });
      expect(
        (await build().createShipment(CALLER, { quotationId: quotation!.id })).snapshot()
          .carrierName,
      ).toBe('Rapido Transportes Ltda');
    });

    it('answers not found for an unknown quotation, order or carrier', async () => {
      quotation = null;
      await expect(build().createShipment(CALLER, { quotationId: 'x' })).rejects.toMatchObject({
        kind: 'not_found',
      });
      quotation = quotationSummary();
      order = null;
      await expect(build().createShipment(CALLER, { quotationId: 'x' })).rejects.toMatchObject({
        kind: 'not_found',
      });
      order = orderSummary();
      carrier = null;
      await expect(build().createShipment(CALLER, { quotationId: 'x' })).rejects.toMatchObject({
        kind: 'not_found',
      });
    });

    it.each(['quoted', 'no_quote', 'expired'] as const)(
      'refuses a %s quotation',
      async (status) => {
        quotation = quotationSummary({ status, selectedQuote: null });
        await expect(build().createShipment(CALLER, { quotationId: 'x' })).rejects.toMatchObject({
          code: 'QUOTATION_NOT_SELECTED',
        });
      },
    );

    it('refuses an expired selected quote', async () => {
      clock = new Date(T0.getTime() + 24 * HOUR);
      await expect(build().createShipment(CALLER, { quotationId: 'x' })).rejects.toMatchObject({
        code: 'QUOTE_EXPIRED',
      });
    });

    it.each(['pending_data', 'shipped', 'cancelled'] as const)(
      'refuses a %s order',
      async (status) => {
        order = orderSummary({ status });
        await expect(build().createShipment(CALLER, { quotationId: 'x' })).rejects.toMatchObject({
          code: 'ORDER_NOT_SHIPPABLE',
        });
      },
    );

    it('allows one active shipment per order, and a new one after cancelling', async () => {
      const useCases = build();
      const first = await useCases.createShipment(CALLER, { quotationId: 'x' });
      await expect(useCases.createShipment(CALLER, { quotationId: 'x' })).rejects.toMatchObject({
        code: 'SHIPMENT_ALREADY_ACTIVE',
      });

      await useCases.cancelShipment(CALLER, first.id);
      await expect(useCases.createShipment(CALLER, { quotationId: 'x' })).resolves.toBeDefined();
    });
  });

  describe('order cancellation', () => {
    const tx = {} as TransactionContext;

    it('holds the order in the same transaction that stores the new shipment', async () => {
      const add = vi.spyOn<ShipmentRepository, 'add'>(repository, 'add');

      await build().createShipment(CALLER, { quotationId: 'x' });

      expect(holdForShipment).toHaveBeenCalledWith(CALLER, ORDER_ID, add.mock.calls[0]?.[1]);
      expect(add.mock.calls[0]?.[1]).toBeDefined();
    });

    it('stores no shipment when the order cannot be held', async () => {
      const useCases = build();
      holdForShipment.mockRejectedValueOnce(new Error('order cancelled'));

      await expect(useCases.createShipment(CALLER, { quotationId: 'x' })).rejects.toThrow(
        'order cancelled',
      );
      expect((await useCases.listShipments(CALLER, { limit: 10, offset: 0 })).total).toBe(0);
    });

    it('cancels the open shipment of the order', async () => {
      const useCases = build();
      const { id } = await useCases.createShipment(CALLER, { quotationId: 'x' });

      await useCases.cancelShipmentOfOrder(CALLER, ORDER_ID, tx);

      expect((await useCases.getShipment(CALLER, id)).status).toBe('cancelled');
    });

    it('does nothing when the order has no open shipment', async () => {
      const useCases = build();
      await expect(useCases.cancelShipmentOfOrder(CALLER, ORDER_ID, tx)).resolves.toBeUndefined();
    });

    it('refuses when the shipment is already with the carrier', async () => {
      const useCases = build();
      const { id } = await useCases.createShipment(CALLER, { quotationId: 'x' });
      await useCases.dispatchShipment(CALLER, { id, trackingCode: 'TRK-1' });

      await expect(useCases.cancelShipmentOfOrder(CALLER, ORDER_ID, tx)).rejects.toMatchObject({
        code: 'SHIPMENT_INVALID_TRANSITION',
      });
      expect((await useCases.getShipment(CALLER, id)).status).toBe('dispatched');
    });
  });

  describe('dispatchShipment', () => {
    it('records the dispatch, then tells Orders the order shipped', async () => {
      const useCases = build();
      const { id } = await useCases.createShipment(CALLER, { quotationId: 'x' });
      clock = new Date(T0.getTime() + HOUR);

      const shipment = await useCases.dispatchShipment(CALLER, { id, trackingCode: 'TRK-1' });

      expect(shipment.snapshot()).toMatchObject({
        status: 'dispatched',
        trackingCode: 'TRK-1',
        dispatchedAt: clock,
      });
      expect(markShipped).toHaveBeenCalledWith(CALLER, ORDER_ID, expect.anything());
      expect((await useCases.getShipment(CALLER, id)).status).toBe('dispatched');
    });

    it('does not tell Orders when the transition is invalid', async () => {
      const useCases = build();
      const { id } = await useCases.createShipment(CALLER, { quotationId: 'x' });
      await useCases.cancelShipment(CALLER, id);

      await expect(
        useCases.dispatchShipment(CALLER, { id, trackingCode: 'TRK-1' }),
      ).rejects.toMatchObject({
        code: 'SHIPMENT_INVALID_TRANSITION',
      });
      expect(markShipped).not.toHaveBeenCalled();
    });

    it.each(['pending_data', 'shipped', 'cancelled'] as const)(
      'refuses a shipment whose order became %s, and leaves it untouched',
      async (status) => {
        const useCases = build();
        const { id } = await useCases.createShipment(CALLER, { quotationId: 'x' });
        order = orderSummary({ status });

        await expect(
          useCases.dispatchShipment(CALLER, { id, trackingCode: 'TRK-1' }),
        ).rejects.toMatchObject({ code: 'ORDER_NOT_SHIPPABLE' });
        expect((await useCases.getShipment(CALLER, id)).snapshot()).toMatchObject({
          status: 'created',
          trackingCode: null,
          dispatchedAt: null,
        });
        expect(markShipped).not.toHaveBeenCalled();
      },
    );

    it('rejects a tracking code already used by the same carrier, but not by another', async () => {
      const useCases = build();
      const first = await useCases.createShipment(CALLER, { quotationId: 'x' });
      await useCases.dispatchShipment(CALLER, { id: first.id, trackingCode: 'TRK-1' });

      order = orderSummary({ id: '6f1c1d4e-0000-4000-8000-0000000000a9' });
      quotation = quotationSummary({ orderId: '6f1c1d4e-0000-4000-8000-0000000000a9' });
      const second = await useCases.createShipment(CALLER, { quotationId: 'x' });
      await expect(
        useCases.dispatchShipment(CALLER, { id: second.id, trackingCode: 'TRK-1' }),
      ).rejects.toMatchObject({ code: 'TRACKING_CODE_ALREADY_USED' });
      expect(markShipped).toHaveBeenCalledTimes(1);

      const otherCarrier = '6f1c1d4e-0000-4000-8000-0000000000c9';
      carrier = carrierSummary({ id: otherCarrier });
      quotation = quotationSummary({
        orderId: '6f1c1d4e-0000-4000-8000-0000000000a9',
        selectedQuote: { ...quotationSummary().selectedQuote!, carrierId: otherCarrier },
      });
      await useCases.cancelShipment(CALLER, second.id);
      const third = await useCases.createShipment(CALLER, { quotationId: 'x' });
      await expect(
        useCases.dispatchShipment(CALLER, { id: third.id, trackingCode: 'TRK-1' }),
      ).resolves.toBeDefined();
    });

    it('saves the shipment and marks the order in the same transaction', async () => {
      const useCases = build();
      const { id } = await useCases.createShipment(CALLER, { quotationId: 'x' });
      const save = vi.spyOn<ShipmentRepository, 'save'>(repository, 'save');

      await useCases.dispatchShipment(CALLER, { id, trackingCode: 'TRK-1' });

      const tx = save.mock.calls[0]?.[1];
      expect(tx).toBeDefined();
      expect(markShipped.mock.calls[0]?.[2]).toBe(tx);
      // The order is held before the shipment is written (lock order, ADR-006).
      const held = holdForShipment.mock.calls.length - 1;
      expect(holdForShipment.mock.calls[held]?.[2]).toBe(tx);
      expect(holdForShipment.mock.invocationCallOrder[held]).toBeLessThan(
        save.mock.invocationCallOrder[0]!,
      );
    });

    it('lets a failure in Orders reach the transaction and the caller', async () => {
      // The rollback itself needs a real database: see order-shipment-consistency.integration.test.ts.
      const useCases = build();
      const { id } = await useCases.createShipment(CALLER, { quotationId: 'x' });
      markShipped.mockRejectedValueOnce(new Error('orders down'));

      await expect(
        useCases.dispatchShipment(CALLER, { id, trackingCode: 'TRK-1' }),
      ).rejects.toThrow('orders down');
    });
  });

  describe('cancel, advance, get and list', () => {
    it('cancels before dispatch only', async () => {
      const useCases = build();
      const { id } = await useCases.createShipment(CALLER, { quotationId: 'x' });
      await useCases.dispatchShipment(CALLER, { id, trackingCode: 'TRK-1' });

      await expect(useCases.cancelShipment(CALLER, id)).rejects.toMatchObject({
        code: 'SHIPMENT_INVALID_TRANSITION',
      });
    });

    it('advances along the carrier progress and refuses invalid moves', async () => {
      const useCases = build();
      const { id } = await useCases.createShipment(CALLER, { quotationId: 'x' });
      await useCases.dispatchShipment(CALLER, { id, trackingCode: 'TRK-1' });

      await useCases.advanceShipment(CALLER, { id, to: 'in_transit', occurredAt: T0 });
      await useCases.advanceShipment(CALLER, { id, to: 'out_for_delivery', occurredAt: T0 });
      const deliveredOn = new Date(T0.getTime() + HOUR);
      await useCases.advanceShipment(CALLER, { id, to: 'delivered', occurredAt: deliveredOn });
      expect((await useCases.getShipment(CALLER, id)).snapshot().deliveredAt).toEqual(deliveredOn);
      await expect(
        useCases.advanceShipment(CALLER, { id, to: 'in_transit', occurredAt: T0 }),
      ).rejects.toMatchObject({
        code: 'SHIPMENT_INVALID_TRANSITION',
      });
    });

    it('answers not found for unknown shipments', async () => {
      const useCases = build();
      await expect(useCases.getShipment(CALLER, 'x')).rejects.toMatchObject({ kind: 'not_found' });
      await expect(useCases.cancelShipment(CALLER, 'x')).rejects.toMatchObject({
        kind: 'not_found',
      });
      await expect(
        useCases.dispatchShipment(CALLER, { id: 'x', trackingCode: 'T' }),
      ).rejects.toMatchObject({
        kind: 'not_found',
      });
      await expect(
        useCases.advanceShipment(CALLER, { id: 'x', to: 'lost', occurredAt: T0 }),
      ).rejects.toMatchObject({
        kind: 'not_found',
      });
    });

    it('lists with filters and pagination', async () => {
      const useCases = build();
      const { id } = await useCases.createShipment(CALLER, { quotationId: 'x' });
      await useCases.cancelShipment(CALLER, id);
      await useCases.createShipment(CALLER, { quotationId: 'x' });

      expect((await useCases.listShipments(CALLER, { limit: 10, offset: 0 })).total).toBe(2);
      expect(
        (await useCases.listShipments(CALLER, { status: 'cancelled', limit: 10, offset: 0 }))
          .items[0]?.id,
      ).toBe(id);
      expect(
        (await useCases.listShipments(CALLER, { orderId: 'other', limit: 10, offset: 0 })).total,
      ).toBe(0);
      expect((await useCases.listShipments(CALLER, { limit: 1, offset: 1 })).items).toHaveLength(1);
    });
  });

  describe('concurrent changes', () => {
    const dispatched = async () => {
      const useCases = build();
      const { id } = await useCases.createShipment(CALLER, { quotationId: 'x' });
      await useCases.dispatchShipment(CALLER, { id, trackingCode: 'TRK-1' });
      return { useCases, id };
    };
    /** Makes the next `times` saves lose to a change made in between. */
    const interfere = (times: number) => {
      const save = repository.save.bind(repository);
      return vi.spyOn(repository, 'save').mockImplementation(async (shipment) => {
        if (times-- > 0) await save((await repository.findById(shipment.id))!);
        return save(shipment);
      });
    };

    it('lets only one of dispatch and cancel win, telling Orders only if it was dispatch', async () => {
      const useCases = build();
      const { id } = await useCases.createShipment(CALLER, { quotationId: 'x' });

      const results = await Promise.allSettled([
        useCases.dispatchShipment(CALLER, { id, trackingCode: 'TRK-1' }),
        useCases.cancelShipment(CALLER, id),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect(results.find((r) => r.status === 'rejected')).toMatchObject({
        reason: { code: 'CONCURRENT_MODIFICATION' },
      });
      const { status } = await useCases.getShipment(CALLER, id);
      expect(markShipped).toHaveBeenCalledTimes(status === 'dispatched' ? 1 : 0);
    });

    it('retries a carrier-reported move that lost to another change', async () => {
      const { useCases, id } = await dispatched();
      const save = interfere(2);

      await useCases.advanceShipment(CALLER, { id, to: 'in_transit', occurredAt: T0 });

      expect((await useCases.getShipment(CALLER, id)).status).toBe('in_transit');
      expect(save).toHaveBeenCalledTimes(3);
    });

    it('gives up after repeated conflicts', async () => {
      const { useCases, id } = await dispatched();
      const save = interfere(Number.POSITIVE_INFINITY);

      await expect(
        useCases.advanceShipment(CALLER, { id, to: 'in_transit', occurredAt: T0 }),
      ).rejects.toMatchObject({
        code: 'CONCURRENT_MODIFICATION',
      });
      expect(save).toHaveBeenCalledTimes(5);
    });
  });
});

describe('summarize shipments', () => {
  it('counts shipments by status and the deliveries in [from, to), on time or late', async () => {
    const repository = new InMemoryShipmentRepository();
    const delivered = async (n: number, at: string) => {
      const id = `6f1c1d4e-0000-4000-8000-00000000020${n}`;
      const shipment = Shipment.create(
        shipmentInput({
          id,
          orderId: id.replace('8000', '9000'),
          promisedBy: new Date('2026-12-04T10:00:00.000Z'),
        }),
      );
      shipment.dispatch(`BR${n}`, new Date('2026-12-01T10:00:00.000Z'));
      shipment.advance('delivered', new Date(at), new Date(at));
      await repository.add(shipment);
    };
    await delivered(1, '2026-12-04T10:00:00.000Z'); // on time, at the promised instant
    await delivered(2, '2026-12-04T10:00:00.001Z'); // late
    await delivered(3, '2026-12-05T00:00:00.000Z'); // outside the period

    const summarize = makeSummarizeShipments({ shipments: repository });

    expect(
      await summarize(CALLER, {
        from: new Date('2026-12-04T00:00:00.000Z'),
        to: new Date('2026-12-05T00:00:00.000Z'),
      }),
    ).toEqual({ byStatus: { delivered: 3 }, delivered: { count: 2, onTime: 1 } });
  });
});
