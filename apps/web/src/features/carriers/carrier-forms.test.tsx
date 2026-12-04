// @vitest-environment jsdom
import type { Carrier } from '@tms/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CarrierActiveForm } from './carrier-active-form';
import { EditCarrierForm } from './edit-carrier-form';

const actions = vi.hoisted(() => ({
  updateCarrierAction: vi.fn(),
  setCarrierActiveAction: vi.fn(),
}));
vi.mock('./actions', () => actions);

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const carrier: Carrier = {
  id: '3f0c8a54-6a53-4a9b-9a1e-0d8f3f9a2b10',
  legalName: 'Acme Ltda',
  tradeName: 'Acme',
  cnpj: '11222333000181',
  active: true,
  createdAt: '2026-01-10T12:00:00.000Z',
  updatedAt: '2026-01-10T12:00:00.000Z',
};

const input = (label: RegExp) => screen.getByLabelText<HTMLInputElement>(label);

describe('EditCarrierForm', () => {
  it('starts filled with the carrier and keeps what was typed after a rejection', async () => {
    actions.updateCarrierAction.mockImplementation(async () => ({
      status: 'error',
      message: 'Correct the highlighted fields.',
      fieldErrors: { legalName: 'This field is required.' },
      values: { legalName: '', tradeName: 'Other' },
    }));
    render(<EditCarrierForm carrier={carrier} />);
    expect(input(/Legal name/).value).toBe('Acme Ltda');
    expect(input(/Trade name/).value).toBe('Acme');

    fireEvent.change(input(/Legal name/), { target: { value: '' } });
    fireEvent.change(input(/Trade name/), { target: { value: 'Other' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await screen.findByText('This field is required.');
    expect(input(/Legal name/).value).toBe('');
    expect(input(/Trade name/).value).toBe('Other');
  });
});

describe('CarrierActiveForm', () => {
  it.each([
    [true, 'Deactivate carrier', 'false'],
    [false, 'Activate carrier', 'true'],
  ])('for active=%s offers "%s"', (active, label, wanted) => {
    const { container } = render(<CarrierActiveForm carrier={{ ...carrier, active }} />);

    expect(screen.getByRole('button', { name: label })).toBeDefined();
    expect(container.querySelector<HTMLInputElement>('input[name="active"]')?.value).toBe(wanted);
  });
});
