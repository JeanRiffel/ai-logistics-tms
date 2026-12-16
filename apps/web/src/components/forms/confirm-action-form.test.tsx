// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FormState } from '@/lib/forms/form-state';
import { ConfirmActionForm } from './confirm-action-form';

afterEach(cleanup);

const refused: FormState = {
  status: 'error',
  message: 'A shipped order cannot be cancelled.',
  fieldErrors: {},
  values: {},
};

function setup(offered = true) {
  const action = vi.fn((_previous: FormState, _data: FormData) => Promise.resolve(refused));
  const form = (show: boolean) => (
    <ConfirmActionForm
      action={action}
      id="abc"
      offered={show}
      label="Cancel order"
      title="Cancel this order?"
      description="Its open shipment is cancelled with it."
      confirmLabel="Cancel order"
      dismissLabel="Keep order"
    />
  );
  const view = render(form(offered));
  return { action, rerender: (show: boolean) => view.rerender(form(show)) };
}

const open = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Cancel order' }));
  return screen.getByRole('alertdialog');
};

describe('ConfirmActionForm', () => {
  it('asks first, stating the consequences, and sends nothing when dismissed', () => {
    const { action } = setup();
    const dialog = open();
    expect(dialog.textContent).toContain('Its open shipment is cancelled with it.');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep order' }));

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(action).not.toHaveBeenCalled();
  });

  it('sends the id once confirmed, and keeps the refusal after the step stops being offered', async () => {
    const { action, rerender } = setup();

    fireEvent.click(within(open()).getByRole('button', { name: 'Cancel order' }));
    await screen.findByText('A shipped order cannot be cancelled.');
    rerender(false);

    expect(action.mock.calls[0]?.[1].get('id')).toBe('abc');
    expect(screen.queryByRole('button', { name: 'Cancel order' })).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('cannot be cancelled');
  });

  it('offers nothing when the step is not allowed', () => {
    setup(false);

    expect(screen.queryByRole('button')).toBeNull();
  });
});
