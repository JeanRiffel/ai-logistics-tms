import { describe, expect, it } from 'vitest';
import { measuredItem, receiveInput, T0, unmeasuredItem } from '../testing/order-fixtures.js';
import { Order } from './order.js';

const T1 = new Date('2026-12-02T10:00:00.000Z');

describe('Order.receive', () => {
  it('is ready_to_ship when every item has measures', () => {
    const order = Order.receive(receiveInput());
    expect(order.status).toBe('ready_to_ship');
    expect(order.receivedAt).toBe(T0);
    expect(order.updatedAt).toBe(T0);
  });

  it('is pending_data when an item has no measures', () => {
    const order = Order.receive(receiveInput({ items: [measuredItem, unmeasuredItem] }));
    expect(order.status).toBe('pending_data');
  });

  it('keeps the declared value independent from the items', () => {
    const order = Order.receive(receiveInput({ declaredValueCents: 0 }));
    expect(order.declaredValueCents).toBe(0);
  });

  it('trims source and external reference', () => {
    const order = Order.receive(receiveInput({ source: ' manual ', externalReference: ' PED-1 ' }));
    expect([order.source, order.externalReference]).toEqual(['manual', 'PED-1']);
  });

  it.each([
    ['no items', { items: [] }, 'body.items'],
    ['zero quantity', { items: [{ ...measuredItem, quantity: 0 }] }, 'body.items.0.quantity'],
    [
      'negative unit value',
      { items: [{ ...measuredItem, unitValueCents: -1 }] },
      'body.items.0.unitValueCents',
    ],
    ['zero weight', { items: [{ ...measuredItem, weightGrams: 0 }] }, 'body.items.0.weightGrams'],
    [
      'partial measures',
      { items: [{ ...measuredItem, heightMm: null }] },
      'body.items.0.weightGrams',
    ],
    ['negative declared value', { declaredValueCents: -1 }, 'body.declaredValueCents'],
    [
      'too large a declared value',
      { declaredValueCents: 2_147_483_648 },
      'body.declaredValueCents',
    ],
    [
      'too large a unit value',
      { items: [{ ...measuredItem, unitValueCents: 2_147_483_648 }] },
      'body.items.0.unitValueCents',
    ],
    ['too many units', { items: [{ ...measuredItem, quantity: 10_001 }] }, 'body.items.0.quantity'],
    [
      'too heavy a unit',
      { items: [{ ...measuredItem, weightGrams: 1_000_001 }] },
      'body.items.0.weightGrams',
    ],
    ['too long a side', { items: [{ ...measuredItem, widthMm: 20_001 }] }, 'body.items.0.widthMm'],
    [
      'malformed CEP',
      { deliveryAddress: { ...receiveInput().deliveryAddress, cep: '123' } },
      'body.deliveryAddress.cep',
    ],
    [
      'unknown UF',
      { deliveryAddress: { ...receiveInput().deliveryAddress, state: 'XX' } },
      'body.deliveryAddress.state',
    ],
  ])('rejects %s', (_label, overrides, path) => {
    expect(() => Order.receive(receiveInput(overrides))).toThrow(
      expect.objectContaining({ kind: 'validation', details: [expect.objectContaining({ path })] }),
    );
  });
});

describe('Order state machine', () => {
  it.each(['ready_to_ship', 'pending_data'] as const)('cancels a %s order', (status) => {
    const items = status === 'ready_to_ship' ? [measuredItem] : [unmeasuredItem];
    const order = Order.receive(receiveInput({ items }));
    order.cancel(T1);
    expect(order.status).toBe('cancelled');
    expect(order.updatedAt).toBe(T1);
  });

  it('ships only a ready_to_ship order', () => {
    const order = Order.receive(receiveInput());
    order.markShipped(T1);
    expect(order.status).toBe('shipped');
  });

  it('refuses to ship a pending_data or cancelled order', () => {
    const pending = Order.receive(receiveInput({ items: [unmeasuredItem] }));
    expect(() => pending.markShipped(T1)).toThrow(
      expect.objectContaining({ kind: 'business_rule', code: 'ORDER_NOT_READY_TO_SHIP' }),
    );
    const cancelled = Order.receive(receiveInput());
    cancelled.cancel(T1);
    expect(() => cancelled.markShipped(T1)).toThrow(
      expect.objectContaining({ code: 'ORDER_NOT_READY_TO_SHIP' }),
    );
  });

  it('cannot cancel a shipped or already cancelled order', () => {
    const shipped = Order.receive(receiveInput());
    shipped.markShipped(T1);
    expect(() => shipped.cancel(T1)).toThrow(
      expect.objectContaining({ kind: 'conflict', code: 'ORDER_NOT_CANCELLABLE' }),
    );
    const cancelled = Order.receive(receiveInput());
    cancelled.cancel(T1);
    expect(() => cancelled.cancel(T1)).toThrow(
      expect.objectContaining({ code: 'ORDER_NOT_CANCELLABLE' }),
    );
  });

  it('snapshot and restore do not share mutable state', () => {
    const order = Order.receive(receiveInput());
    const snapshot = order.snapshot();
    snapshot.items[0]!.quantity = 99;
    expect(order.snapshot().items[0]!.quantity).toBe(2);
  });
});
