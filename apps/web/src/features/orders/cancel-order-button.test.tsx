import type { Order } from '@tms/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CancelOrderButton } from './cancel-order-button';

// The real action is server-only; its logic is covered in cancel-record.test.ts.
vi.mock('./actions', () => ({ cancelOrderAction: vi.fn() }));

const render = (status: Order['status']) =>
  renderToStaticMarkup(<CancelOrderButton order={{ id: 'abc', status }} />);

describe('CancelOrderButton', () => {
  it.each(['received', 'pending_data', 'ready_to_ship'] as const)(
    'is offered while %s',
    (status) => {
      expect(render(status)).toContain('Cancel order');
    },
  );

  it.each(['shipped', 'cancelled'] as const)('is not offered when %s', (status) => {
    expect(render(status)).not.toContain('Cancel order');
  });
});
