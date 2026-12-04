// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FormState } from '@/lib/forms/form-state';
import { createOrderAction } from './actions';
import { OrderForm } from './order-form';

// The real action is server-only; its logic is covered in create-order.test.ts.
vi.mock('./actions', () => ({ createOrderAction: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const input = (label: string, index = 0) =>
  screen.getAllByLabelText<HTMLInputElement>(label)[index]!;
const type = (element: Element, value: string) => fireEvent.change(element, { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

function rejectWith(fieldErrors: Record<string, string>) {
  vi.mocked(createOrderAction).mockImplementation((): Promise<FormState> =>
    Promise.resolve({ status: 'error', message: 'Check the fields.', fieldErrors, values: {} }),
  );
}

describe('OrderForm', () => {
  it('adds and removes items, keeping what was typed and numbering the fields in order', () => {
    render(<OrderForm />);
    expect(screen.queryByRole('button', { name: /Remove item/ })).toBeNull();

    click('Add item');
    type(input('SKU', 0), 'FIRST');
    type(input('SKU', 1), 'SECOND');
    click('Remove item 1');

    expect(screen.getAllByLabelText('SKU')).toHaveLength(1);
    expect(input('SKU').value).toBe('SECOND');
    expect(input('SKU').name).toBe('items.0.sku');
  });

  it('sends the typed fields and keeps them after a rejection', async () => {
    rejectWith({ 'recipient.name': 'This field is required.' });
    render(<OrderForm />);
    type(input('Source'), 'manual');
    type(screen.getByLabelText('State (UF)'), 'RJ');

    click('Create order');
    await screen.findByText('Check the fields.');

    const sent = vi.mocked(createOrderAction).mock.calls[0]![1];
    expect(sent.get('source')).toBe('manual');
    expect(sent.get('deliveryAddress.state')).toBe('RJ');
    expect(input('Source').value).toBe('manual');
    expect(screen.getByLabelText<HTMLSelectElement>('State (UF)').value).toBe('RJ');
    expect(input('Name').getAttribute('aria-invalid')).toBe('true');
  });

  it('keeps an item error on its row when another row is removed', async () => {
    rejectWith({ 'items.1.sku': 'This field is required.' });
    render(<OrderForm />);
    click('Add item');
    click('Create order');
    await screen.findByText('Check the fields.');

    click('Remove item 1');

    await waitFor(() => expect(input('SKU').getAttribute('aria-invalid')).toBe('true'));
  });
});
