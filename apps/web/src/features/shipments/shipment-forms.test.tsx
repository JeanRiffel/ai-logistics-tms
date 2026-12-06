// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CreateShipmentForm } from './create-shipment-form';
import { DispatchShipmentForm } from './dispatch-shipment-form';

const actions = vi.hoisted(() => ({
  createShipmentAction: vi.fn(),
  dispatchShipmentAction: vi.fn(),
}));
vi.mock('./actions', () => actions);

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const ID = '3f0c8a54-6a53-4a9b-9a1e-0d8f3f9a2b10';

describe('CreateShipmentForm', () => {
  it('sends the quotation and shows why the API refused', async () => {
    actions.createShipmentAction.mockImplementation(async () => ({
      status: 'error',
      message: 'The order already has an active shipment.',
      fieldErrors: {},
      values: {},
    }));
    const { container } = render(<CreateShipmentForm quotationId={ID} />);
    expect(container.querySelector<HTMLInputElement>('input[name="quotationId"]')?.value).toBe(ID);

    fireEvent.click(screen.getByRole('button', { name: 'Create shipment' }));

    await screen.findByText('The order already has an active shipment.');
    const sent = actions.createShipmentAction.mock.calls[0]?.[1] as FormData;
    expect(sent.get('quotationId')).toBe(ID);
  });
});

describe('DispatchShipmentForm', () => {
  it('keeps the typed code and shows the field error after a rejection', async () => {
    actions.dispatchShipmentAction.mockImplementation(async () => ({
      status: 'error',
      message: 'Correct the highlighted fields.',
      fieldErrors: { trackingCode: 'This field is required.' },
      values: { trackingCode: 'BR 1' },
    }));
    render(<DispatchShipmentForm shipmentId={ID} />);

    fireEvent.change(screen.getByLabelText(/Tracking code/), { target: { value: 'BR 1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record dispatch' }));

    await screen.findByText('This field is required.');
    expect(screen.getByLabelText<HTMLInputElement>(/Tracking code/).value).toBe('BR 1');
    const sent = actions.dispatchShipmentAction.mock.calls[0]?.[1] as FormData;
    expect(sent.get('id')).toBe(ID);
    expect(sent.get('trackingCode')).toBe('BR 1');
  });

  it('warns that nothing is sent to the carrier', () => {
    render(<DispatchShipmentForm shipmentId={ID} />);

    expect(screen.getByText(/does not contact the carrier/)).toBeDefined();
  });
});
