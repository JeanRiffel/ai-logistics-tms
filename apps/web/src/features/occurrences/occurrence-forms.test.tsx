// @vitest-environment jsdom
import type { Occurrence } from '@tms/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OccurrenceActions } from './occurrence-actions';
import { OpenOccurrenceForm } from './open-occurrence-form';
import {
  closedOccurrence,
  inProgressOccurrence,
  openOccurrence,
  resolvedOccurrence,
} from './testing';

const actions = vi.hoisted(() => ({
  occurrenceStepAction: vi.fn(),
  openOccurrenceAction: vi.fn(),
}));
vi.mock('./actions', () => actions);

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const success = (message: string) => async () => ({
  status: 'success',
  message,
  fieldErrors: {},
  values: {},
});

const renderActions = (occurrence: Occurrence) =>
  render(<OccurrenceActions occurrence={occurrence} />);

const formNames = () => screen.getAllByRole('form').map((form) => form.getAttribute('aria-label'));

const sent = () => actions.occurrenceStepAction.mock.calls[0]?.[1] as FormData;

describe('OccurrenceActions', () => {
  it.each([
    [
      openOccurrence,
      ['Assign owner', 'Add investigation note', 'Resolve', 'Close as a false positive'],
    ],
    [
      inProgressOccurrence,
      ['Reassign owner', 'Add investigation note', 'Resolve', 'Close as a false positive'],
    ],
    [resolvedOccurrence, ['Add investigation note', 'Confirm the resolution and close']],
    [closedOccurrence, ['Reopen']],
  ])('offers the steps allowed for a %s occurrence', (occurrence, expected) => {
    renderActions(occurrence);

    expect(formNames()).toEqual(expected);
  });

  it('says steps are recorded under the signed-in user, without asking who acts', () => {
    renderActions(openOccurrence);

    expect(screen.getByText(/recorded in the history under your name/)).toBeDefined();
    expect(screen.queryByLabelText(/actor/i)).toBeNull();
  });

  it('assigns an owner without confirmation and shows the success', async () => {
    actions.occurrenceStepAction.mockImplementation(success('Owner assigned.'));
    renderActions(openOccurrence);

    const form = screen.getByRole('form', { name: 'Assign owner' });
    fireEvent.change(within(form).getByLabelText(/Owner/), { target: { value: 'Bruno Lima' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Assign' }));

    await screen.findByText('Owner assigned.');
    expect(sent().get('step')).toBe('assign');
    expect(sent().get('id')).toBe(openOccurrence.id);
    expect(sent().get('assign.assignee')).toBe('Bruno Lima');
    expect(sent().has('actor')).toBe(false);
  });

  it('adds a note and keeps it after a refusal', async () => {
    actions.occurrenceStepAction.mockImplementation(async () => ({
      status: 'error',
      message: 'Correct the highlighted fields.',
      fieldErrors: { 'note.note': 'Must have 1 to 2000 characters' },
      values: { 'note.note': 'Called the carrier' },
    }));
    renderActions(inProgressOccurrence);

    const form = screen.getByRole('form', { name: 'Add investigation note' });
    fireEvent.change(within(form).getByLabelText(/Note/), {
      target: { value: 'Called the carrier' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Add note' }));

    await screen.findByText('Must have 1 to 2000 characters');
    expect(within(form).getByLabelText<HTMLTextAreaElement>(/Note/).value).toBe(
      'Called the carrier',
    );
  });

  it('asks for confirmation before resolving, and sends outcome and summary', async () => {
    actions.occurrenceStepAction.mockImplementation(success('Occurrence resolved.'));
    renderActions(inProgressOccurrence);

    const form = screen.getByRole('form', { name: 'Resolve' });
    fireEvent.change(within(form).getByLabelText('Outcome'), { target: { value: 'delivered' } });
    fireEvent.change(within(form).getByLabelText(/Summary/), {
      target: { value: 'Delivered late' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Resolve…' }));

    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Resolve this occurrence?')).toBeDefined();
    expect(actions.occurrenceStepAction).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Resolve' }));

    await screen.findByText('Occurrence resolved.');
    expect(sent().get('step')).toBe('resolve');
    expect(sent().get('resolve.outcome')).toBe('delivered');
    expect(sent().get('resolve.summary')).toBe('Delivered late');
  });

  it('sends nothing when the confirmation is cancelled', async () => {
    renderActions(resolvedOccurrence);

    const form = screen.getByRole('form', { name: 'Confirm the resolution and close' });
    fireEvent.click(within(form).getByRole('button', { name: 'Close occurrence…' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(actions.occurrenceStepAction).not.toHaveBeenCalled();
  });

  it('closes a resolved occurrence after confirmation', async () => {
    actions.occurrenceStepAction.mockImplementation(success('Occurrence closed.'));
    renderActions(resolvedOccurrence);

    const form = screen.getByRole('form', { name: 'Confirm the resolution and close' });
    fireEvent.click(within(form).getByRole('button', { name: 'Close occurrence…' }));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Close' }),
    );

    await screen.findByText('Occurrence closed.');
    expect(sent().get('step')).toBe('close_resolved');
  });

  it('closes as a false positive with its reason after confirmation', async () => {
    actions.occurrenceStepAction.mockImplementation(
      success('Occurrence closed as a false positive.'),
    );
    renderActions(openOccurrence);

    const form = screen.getByRole('form', { name: 'Close as a false positive' });
    fireEvent.change(within(form).getByLabelText(/Reason/), {
      target: { value: 'Wrong parcel scanned' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Close as false positive…' }));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Close as false positive',
      }),
    );

    await screen.findByText('Occurrence closed as a false positive.');
    expect(sent().get('step')).toBe('close_false_positive');
    expect(sent().get('close_false_positive.note')).toBe('Wrong parcel scanned');
  });

  it('reopens a closed occurrence after confirmation', async () => {
    actions.occurrenceStepAction.mockImplementation(success('Occurrence reopened.'));
    renderActions(closedOccurrence);

    fireEvent.click(screen.getByRole('button', { name: 'Reopen…' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/resolution is cleared/)).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reopen' }));

    await screen.findByText('Occurrence reopened.');
    expect(sent().get('step')).toBe('reopen');
  });

  it('skips the confirmation for incomplete input and shows the field errors', async () => {
    actions.occurrenceStepAction.mockImplementation(async () => ({
      status: 'error',
      message: 'Correct the highlighted fields.',
      fieldErrors: { 'resolve.outcome': 'This field is required.' },
      values: {},
    }));
    renderActions(openOccurrence);

    const form = screen.getByRole('form', { name: 'Resolve' });
    fireEvent.click(within(form).getByRole('button', { name: 'Resolve…' }));

    await screen.findByText('This field is required.');
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('shows why the API refused a step that is no longer allowed', async () => {
    actions.occurrenceStepAction.mockImplementation(async () => ({
      status: 'error',
      message: 'A closed occurrence cannot be assigned.',
      requestId: 'req-1',
      fieldErrors: {},
      values: { 'assign.assignee': 'Bruno' },
    }));
    renderActions(openOccurrence);

    const form = screen.getByRole('form', { name: 'Assign owner' });
    fireEvent.change(within(form).getByLabelText(/Owner/), { target: { value: 'Bruno' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Assign' }));

    const alert = await screen.findByText('A closed occurrence cannot be assigned.');
    expect(alert.closest('[role="alert"]')).not.toBeNull();
    expect(screen.getByText('Reference: req-1')).toBeDefined();
  });

  it('keeps the outcome message when the answer changes the offered steps', async () => {
    actions.occurrenceStepAction.mockImplementation(success('Occurrence resolved.'));
    const { rerender } = renderActions(inProgressOccurrence);

    const form = screen.getByRole('form', { name: 'Resolve' });
    fireEvent.change(within(form).getByLabelText('Outcome'), { target: { value: 'other' } });
    fireEvent.change(within(form).getByLabelText(/Summary/), { target: { value: 'Done' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Resolve…' }));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Resolve' }),
    );
    await screen.findByText('Occurrence resolved.');

    // The page is read again after the step.
    rerender(<OccurrenceActions occurrence={resolvedOccurrence} />);

    expect(screen.getByText('Occurrence resolved.')).toBeDefined();
    expect(formNames()).toEqual(['Add investigation note', 'Confirm the resolution and close']);
  });
});

describe('OpenOccurrenceForm', () => {
  it('prefills the shipment and keeps the input after a refusal', async () => {
    actions.openOccurrenceAction.mockImplementation(async () => ({
      status: 'error',
      message: 'This shipment already has an active occurrence of this type and cause.',
      fieldErrors: {},
      values: {
        shipmentId: openOccurrence.shipmentId,
        type: 'delay',
        severity: 'high',
        cause: 'hub congestion',
        description: 'Stuck',
      },
    }));
    render(<OpenOccurrenceForm shipmentId={openOccurrence.shipmentId} />);

    expect(screen.getByLabelText<HTMLInputElement>(/Shipment ID/).value).toBe(
      openOccurrence.shipmentId,
    );
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'delay' } });
    fireEvent.change(screen.getByLabelText('Severity'), { target: { value: 'high' } });
    fireEvent.change(screen.getByLabelText(/Cause/), { target: { value: 'hub congestion' } });
    fireEvent.change(screen.getByLabelText(/Description/), { target: { value: 'Stuck' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open occurrence' }));

    await screen.findByText(/already has an active occurrence/);
    expect(screen.getByLabelText<HTMLInputElement>(/Cause/).value).toBe('hub congestion');
    const data = actions.openOccurrenceAction.mock.calls[0]?.[1] as FormData;
    expect(data.get('shipmentId')).toBe(openOccurrence.shipmentId);
    expect(data.get('type')).toBe('delay');
    expect(data.has('actor')).toBe(false);
  });

  it('sends the tracking event that is the evidence', async () => {
    actions.openOccurrenceAction.mockImplementation(async () => ({
      status: 'error',
      message: 'x',
      fieldErrors: {},
      values: {},
    }));
    const trackingEventId = '00000000-0000-4000-8000-000000000002';
    render(
      <OpenOccurrenceForm
        shipmentId={openOccurrence.shipmentId}
        trackingEventId={trackingEventId}
      />,
    );

    expect(screen.getByText(/identifies the shipment/)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Open occurrence' }));

    await waitFor(() => expect(actions.openOccurrenceAction).toHaveBeenCalled());
    const data = actions.openOccurrenceAction.mock.calls[0]?.[1] as FormData;
    expect(data.get('trackingEventId')).toBe(trackingEventId);
  });
});
