import type { Shipment } from '@tms/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CancelShipmentButton } from './cancel-shipment-button';

// The real action is server-only; its logic is covered in cancel-record.test.ts.
vi.mock('./actions', () => ({ cancelShipmentAction: vi.fn() }));

const render = (status: Shipment['status']) =>
  renderToStaticMarkup(<CancelShipmentButton shipment={{ id: 'abc', status }} />);

describe('CancelShipmentButton', () => {
  it.each(['created'] as const)('is offered while %s', (status) => {
    expect(render(status)).toContain('Cancel shipment');
  });

  it.each([
    'dispatched',
    'in_transit',
    'out_for_delivery',
    'delivered',
    'returning',
    'returned',
    'lost',
    'cancelled',
  ] as const)('is not offered when %s', (status) => {
    expect(render(status)).not.toContain('Cancel shipment');
  });
});
