import { createApiClient } from '@tms/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openOccurrence } from './open-occurrence';
import { OCCURRENCE_STEPS, STEPS_BY_STATUS, performOccurrenceStep } from './occurrence-steps';
import {
  closedOccurrence,
  inProgressOccurrence,
  openOccurrence as openRecord,
  resolvedOccurrence,
} from './testing';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const ACTOR = 'demo-operator';
const ID = openRecord.id;
const BASE = `http://api.test/api/v1/occurrences`;

function form(fields: Record<string, string>) {
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) formData.set(name, value);
  return formData;
}

function apiAnswering(status: number, body: unknown) {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
  return { fetch, api: createApiClient({ baseUrl: 'http://api.test', fetch }) };
}

const errorBody = (code: string, message: string, details?: unknown) => ({
  error: { code, message, requestId: 'req-1', ...(details ? { details } : {}) },
});

const sentBody = (fetch: ReturnType<typeof apiAnswering>['fetch']) =>
  JSON.parse(String(fetch.mock.calls[0]?.[1]?.body)) as unknown;

describe('performOccurrenceStep', () => {
  it.each([
    [
      'assign',
      { 'assign.assignee': '  Bruno Lima ', 'assign.note': 'Owns the hub' },
      'assign',
      { assignee: 'Bruno Lima', note: 'Owns the hub' },
      inProgressOccurrence,
    ],
    [
      'note',
      { 'note.note': 'Called the carrier' },
      'notes',
      { note: 'Called the carrier' },
      inProgressOccurrence,
    ],
    [
      'resolve',
      { 'resolve.outcome': 'delivered', 'resolve.summary': 'Delivered late' },
      'resolve',
      { outcome: 'delivered', summary: 'Delivered late' },
      resolvedOccurrence,
    ],
    ['close_resolved', {}, 'close', { reason: 'resolved' }, closedOccurrence],
    [
      'close_false_positive',
      { 'close_false_positive.note': 'Carrier scanned the wrong parcel' },
      'close',
      { reason: 'false_positive', note: 'Carrier scanned the wrong parcel' },
      closedOccurrence,
    ],
    [
      'reopen',
      { 'reopen.note': 'Customer reports it missing' },
      'reopen',
      { note: 'Customer reports it missing' },
      openRecord,
    ],
  ])('%s posts the contract body with the demo actor', async (step, fields, path, body, answer) => {
    const { fetch, api } = apiAnswering(200, answer);

    const result = await performOccurrenceStep(api, form({ id: ID, step, ...fields }), ACTOR);

    expect(fetch.mock.calls[0]?.[0]).toBe(`${BASE}/${ID}/${path}`);
    expect(sentBody(fetch)).toEqual({ ...body, actor: ACTOR });
    expect(result).toEqual({ ok: true, occurrenceId: ID, step });
  });

  it('leaves out an empty optional note', async () => {
    const { fetch, api } = apiAnswering(200, inProgressOccurrence);

    await performOccurrenceStep(
      api,
      form({ id: ID, step: 'assign', 'assign.assignee': 'Bruno', 'assign.note': '   ' }),
      ACTOR,
    );

    expect(sentBody(fetch)).toEqual({ assignee: 'Bruno', actor: ACTOR });
  });

  it('never takes the actor from the form', async () => {
    const { fetch, api } = apiAnswering(200, inProgressOccurrence);

    await performOccurrenceStep(
      api,
      form({
        id: ID,
        step: 'note',
        'note.note': 'x',
        actor: 'assistant',
        'note.actor': 'assistant',
      }),
      ACTOR,
    );

    expect(sentBody(fetch)).toMatchObject({ actor: ACTOR });
  });

  it.each([
    ['resolve', { 'resolve.summary': 'Done' }, 'resolve.outcome'],
    ['resolve', { 'resolve.outcome': 'delivered', 'resolve.summary': ' ' }, 'resolve.summary'],
    ['assign', { 'assign.assignee': '' }, 'assign.assignee'],
    ['note', { 'note.note': 'x'.repeat(2001) }, 'note.note'],
  ])('refuses incomplete %s input without calling the API', async (step, fields, errorField) => {
    const { fetch, api } = apiAnswering(200, inProgressOccurrence);

    const result = await performOccurrenceStep(api, form({ id: ID, step, ...fields }), ACTOR);

    expect(fetch).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, stale: false, state: { status: 'error' } });
    if (!result.ok) {
      expect(result.state.fieldErrors[errorField]).toBeTruthy();
      expect(result.state.values).toMatchObject(fields);
    }
  });

  it('shows the reason of an invalid transition and asks for a fresh read', async () => {
    const { api } = apiAnswering(
      422,
      errorBody('OCCURRENCE_INVALID_TRANSITION', 'A closed occurrence cannot be resolved'),
    );

    const result = await performOccurrenceStep(
      api,
      form({ id: ID, step: 'resolve', 'resolve.outcome': 'other', 'resolve.summary': 'Done' }),
      ACTOR,
    );

    expect(result).toMatchObject({
      ok: false,
      stale: true,
      state: {
        message: 'A closed occurrence cannot be resolved.',
        requestId: 'req-1',
        values: { 'resolve.summary': 'Done' },
      },
    });
  });

  it('shows the conflict when reopening would duplicate an active occurrence', async () => {
    const message =
      'This shipment already has an active occurrence of this type and cause; add to it instead';
    const { api } = apiAnswering(409, errorBody('OCCURRENCE_ALREADY_OPEN', message));

    const result = await performOccurrenceStep(api, form({ id: ID, step: 'reopen' }), ACTOR);

    expect(result).toMatchObject({ ok: false, stale: true, state: { message: `${message}.` } });
  });

  it("places the API's refusal of a false positive without a reason on the reason field", async () => {
    const { fetch, api } = apiAnswering(
      400,
      errorBody('VALIDATION_FAILED', 'Must have 1 to 2000 characters', [
        { path: 'body.note', message: 'Must have 1 to 2000 characters' },
      ]),
    );

    const result = await performOccurrenceStep(
      api,
      form({ id: ID, step: 'close_false_positive', 'close_false_positive.note': '  ' }),
      ACTOR,
    );

    // The rule lives in the API; the empty reason is left out of the request.
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
      reason: 'false_positive',
      actor: ACTOR,
    });
    expect(result.ok === false && result.state.fieldErrors).toEqual({
      'close_false_positive.note': 'Must have 1 to 2000 characters',
    });
  });

  it('places API field errors on the form of the step', async () => {
    const { api } = apiAnswering(
      400,
      errorBody('VALIDATION_FAILED', 'Invalid request', [
        { path: 'body.assignee', message: 'Too long' },
      ]),
    );

    const result = await performOccurrenceStep(
      api,
      form({ id: ID, step: 'assign', 'assign.assignee': 'Bruno' }),
      ACTOR,
    );

    expect(result.ok === false && result.state.fieldErrors).toEqual({
      'assign.assignee': 'Too long',
    });
    expect(result.ok === false && result.stale).toBe(false);
  });

  it('says the outcome is unknown when there is no answer', async () => {
    const api = createApiClient({
      baseUrl: 'http://api.test',
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    });

    const result = await performOccurrenceStep(
      api,
      form({ id: ID, step: 'note', 'note.note': 'x' }),
      ACTOR,
    );

    expect(result.ok === false && result.state.message).toMatch(/may or may not have been saved/);
    expect(result.ok === false && result.stale).toBe(false);
  });

  it.each([
    [{ id: 'abc', step: 'note', 'note.note': 'x' }],
    [{ id: ID, step: 'delete', 'note.note': 'x' }],
  ])('does not call the API for a tampered form %#', async (fields) => {
    const { fetch, api } = apiAnswering(200, inProgressOccurrence);

    await expect(performOccurrenceStep(api, form(fields), ACTOR)).resolves.toMatchObject({
      ok: false,
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('STEPS_BY_STATUS', () => {
  it('follows the transition table of the API', () => {
    expect(STEPS_BY_STATUS).toEqual({
      open: ['assign', 'note', 'resolve', 'close_false_positive'],
      in_progress: ['assign', 'note', 'resolve', 'close_false_positive'],
      resolved: ['note', 'close_resolved'],
      closed: ['reopen'],
    });
  });

  it('offers every step in some status', () => {
    const offered = new Set(Object.values(STEPS_BY_STATUS).flat());
    expect([...offered].sort()).toEqual([...OCCURRENCE_STEPS].sort());
  });
});

describe('openOccurrence', () => {
  const typed = {
    shipmentId: openRecord.shipmentId,
    type: 'delay',
    severity: 'high',
    cause: 'hub congestion',
    description: 'Stuck at the hub',
  };

  it('posts the occurrence with the demo actor and returns where to go', async () => {
    const { fetch, api } = apiAnswering(201, openRecord);

    const result = await openOccurrence(api, form(typed), ACTOR);

    expect(fetch.mock.calls[0]?.[0]).toBe(BASE);
    expect(sentBody(fetch)).toEqual({ ...typed, actor: ACTOR });
    expect(result).toEqual({ ok: true, occurrenceId: openRecord.id });
  });

  it('sends the tracking event that is the evidence', async () => {
    const { fetch, api } = apiAnswering(201, openRecord);
    const trackingEventId = '00000000-0000-4000-8000-000000000002';

    await openOccurrence(api, form({ ...typed, trackingEventId }), ACTOR);

    expect(sentBody(fetch)).toMatchObject({ trackingEventId });
  });

  it('refuses missing fields without calling the API, keeping what was typed', async () => {
    const { fetch, api } = apiAnswering(201, openRecord);

    const result = await openOccurrence(api, form({ ...typed, type: '', cause: ' ' }), ACTOR);

    expect(fetch).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ok: false,
      state: {
        fieldErrors: { type: 'This field is required.', cause: 'This field is required.' },
        values: { description: 'Stuck at the hub' },
      },
    });
  });

  it("places the API's request for a shipment, when there is no tracking event, on its field", async () => {
    const { fetch, api } = apiAnswering(
      400,
      errorBody('VALIDATION_FAILED', 'Provide a shipmentId or a trackingEventId', [
        { path: 'body.shipmentId', message: 'Required when there is no trackingEventId' },
      ]),
    );

    const result = await openOccurrence(api, form({ ...typed, shipmentId: '' }), ACTOR);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(result.ok === false && result.state.fieldErrors).toEqual({
      shipmentId: 'Required when there is no trackingEventId',
    });
  });

  it('refuses a shipment id that is not a UUID', async () => {
    const { fetch, api } = apiAnswering(201, openRecord);

    const result = await openOccurrence(api, form({ ...typed, shipmentId: 'BR123' }), ACTOR);

    expect(fetch).not.toHaveBeenCalled();
    expect(result.ok === false && result.state.fieldErrors.shipmentId).toBeTruthy();
  });

  it.each([
    [409, 'OCCURRENCE_ALREADY_OPEN', 'This shipment already has an active occurrence'],
    [422, 'TRACKING_EVENT_SHIPMENT_MISMATCH', 'The tracking event belongs to a different shipment'],
  ])('shows the API reason for a %i %s', async (status, code, message) => {
    const { api } = apiAnswering(status, errorBody(code, message));

    await expect(openOccurrence(api, form(typed), ACTOR)).resolves.toMatchObject({
      ok: false,
      state: { message: `${message}.`, values: { cause: 'hub congestion' } },
    });
  });
});
