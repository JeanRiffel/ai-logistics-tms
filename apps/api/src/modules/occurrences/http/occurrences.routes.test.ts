import {
  ApiErrorResponseSchema,
  ListOccurrencesResponseSchema,
  OccurrenceSchema,
  OccurrencesSummarySchema,
  type Occurrence,
} from '@tms/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppInstance } from '../../../shared/http/types.js';
import { buildOccurrencesApp } from '../testing/build-occurrences-app.js';
import { EVENT_ID, SHIPMENT_ID, UNKNOWN_ID } from '../testing/occurrence-fixtures.js';

const BASE = '/occurrences';

describe('occurrences HTTP API', () => {
  let app: AppInstance;

  beforeEach(async () => {
    app = await buildOccurrencesApp();
  });

  afterEach(async () => {
    await app.close();
  });

  const body = (overrides = {}) => ({
    shipmentId: SHIPMENT_ID,
    type: 'delay',
    severity: 'medium',
    cause: 'Hub backlog',
    description: 'No movement for 3 days',
    ...overrides,
  });
  const open = (overrides = {}) =>
    app.inject({ method: 'POST', url: BASE, payload: body(overrides) });
  const openOk = async (overrides = {}) => (await open(overrides)).json<Occurrence>();
  const post = (id: string, action: string, payload: object) =>
    app.inject({ method: 'POST', url: `${BASE}/${id}/${action}`, payload });

  describe('POST /occurrences', () => {
    it('opens an occurrence with the contract shape and its first history entry', async () => {
      const response = await open();

      expect(response.statusCode).toBe(201);
      expect(OccurrenceSchema.parse(response.json())).toMatchObject({
        status: 'open',
        source: 'manual',
        cause: 'hub backlog',
        actions: [{ kind: 'opened' }],
      });
    });

    it('rejects a body that sets the actor: the actor is always the caller', async () => {
      const response = await open({ actor: 'someone-else' });

      expect(response.statusCode).toBe(400);
      expect(ApiErrorResponseSchema.parse(response.json()).error.code).toBe('VALIDATION_FAILED');
    });

    it('opens from a tracking event', async () => {
      const response = await open({ shipmentId: undefined, trackingEventId: EVENT_ID });

      expect(response.statusCode).toBe(201);
      expect(response.json()).toMatchObject({
        source: 'tracking_event',
        trackingEventId: EVENT_ID,
        shipmentId: SHIPMENT_ID,
      });
    });

    it('returns 400 for an invalid body, or when neither shipment nor event is given', async () => {
      const invalid = await open({ type: 'sunburn', description: '' });
      expect(invalid.statusCode).toBe(400);
      expect(ApiErrorResponseSchema.parse(invalid.json()).error.code).toBe('VALIDATION_FAILED');

      // Checked by the use case, not the schema: the detail still names the body field.
      const missing = await open({ shipmentId: undefined });
      expect(missing.statusCode).toBe(400);
      expect(ApiErrorResponseSchema.parse(missing.json()).error).toMatchObject({
        code: 'VALIDATION_FAILED',
        details: [
          { path: 'body.shipmentId', message: 'Required when there is no trackingEventId' },
        ],
      });
    });

    it('returns 404 for an unknown shipment or event, 409 for a duplicate, 422 for an unmatched event', async () => {
      expect((await open({ shipmentId: UNKNOWN_ID })).statusCode).toBe(404);
      expect((await open({ shipmentId: undefined, trackingEventId: UNKNOWN_ID })).statusCode).toBe(
        404,
      );
      await open();
      const duplicate = await open();
      expect(duplicate.statusCode).toBe(409);
      expect(duplicate.json().error.code).toBe('OCCURRENCE_ALREADY_OPEN');
      const unmatched = await open({
        shipmentId: undefined,
        trackingEventId: '6f1c1d4e-0000-4000-8000-0000000000e2',
      });
      expect(unmatched.statusCode).toBe(422);
      expect(unmatched.json().error.code).toBe('TRACKING_EVENT_NOT_MATCHED');
    });
  });

  describe('UUID letter case', () => {
    it('accepts an uppercase shipmentId together with its tracking event', async () => {
      const response = await open({
        shipmentId: SHIPMENT_ID.toUpperCase(),
        trackingEventId: EVENT_ID,
      });

      expect(response.statusCode).toBe(201);
      expect(response.json()).toMatchObject({
        shipmentId: SHIPMENT_ID,
        trackingEventId: EVENT_ID,
      });
    });

    it('answers with lowercase ids whatever case was sent, and finds by any case', async () => {
      const response = await open({
        shipmentId: undefined,
        trackingEventId: EVENT_ID.toUpperCase(),
      });

      expect(response.statusCode).toBe(201);
      const created = response.json<Occurrence>();
      expect(created.trackingEventId).toBe(EVENT_ID);

      const found = await app.inject({
        method: 'GET',
        url: `${BASE}/${created.id.toUpperCase()}`,
      });
      expect(found.statusCode).toBe(200);
      const listed = await app.inject({
        method: 'GET',
        url: `${BASE}?shipmentId=${SHIPMENT_ID.toUpperCase()}`,
      });
      expect(listed.json().total).toBe(1);
    });
  });

  describe('handling', () => {
    it('rejects an actor in the body of every handling step', async () => {
      const { id } = await openOk();
      const bodies: [string, object][] = [
        ['assign', { assignee: 'bruno' }],
        ['notes', { note: 'x' }],
        ['resolve', { outcome: 'delivered', summary: 'x' }],
        ['close', { reason: 'false_positive', note: 'x' }],
        ['reopen', {}],
      ];
      for (const [action, payload] of bodies) {
        const response = await post(id, action, { ...payload, actor: 'someone-else' });
        expect(response.statusCode, action).toBe(400);
      }
      const after = await app.inject({ method: 'GET', url: `${BASE}/${id}` });
      expect(after.json<Occurrence>().actions).toHaveLength(1);
    });

    it('records the caller as the actor of each step', async () => {
      const { id } = await openOk();
      await post(id, 'notes', { note: 'Called carrier' });

      const history = (
        await app.inject({ method: 'GET', url: `${BASE}/${id}` })
      ).json<Occurrence>();
      expect(history.actions.map((a) => [a.kind, a.actor, a.verified])).toEqual([
        ['opened', 'Tester', true],
        ['note', 'Tester', true],
      ]);
    });

    it('walks the whole lifecycle and returns the history on GET', async () => {
      const { id } = await openOk();

      expect((await post(id, 'assign', { assignee: 'bruno' })).json().status).toBe('in_progress');
      expect((await post(id, 'notes', { note: 'Called carrier' })).statusCode).toBe(200);
      const resolved = await post(id, 'resolve', {
        outcome: 'delivered',
        summary: 'Delivered',
      });
      expect(resolved.json()).toMatchObject({
        status: 'resolved',
        resolution: { outcome: 'delivered' },
      });
      expect((await post(id, 'close', { reason: 'resolved' })).json().status).toBe('closed');
      expect((await post(id, 'reopen', { note: 'Not received' })).json().status).toBe('open');

      const found = await app.inject({ url: `${BASE}/${id}` });
      expect(OccurrenceSchema.parse(found.json()).actions.map((a) => a.kind)).toEqual([
        'opened',
        'assigned',
        'note',
        'resolved',
        'closed',
        'reopened',
      ]);
    });

    it('returns 422 for a transition that is not allowed', async () => {
      const { id } = await openOk();

      const response = await post(id, 'close', { reason: 'resolved' });

      expect(response.statusCode).toBe(422);
      expect(response.json().error.code).toBe('OCCURRENCE_INVALID_TRANSITION');
    });

    it('returns 400 for invalid bodies and 404 for an unknown occurrence', async () => {
      const { id } = await openOk();

      expect((await post(id, 'assign', {})).statusCode).toBe(400);
      expect((await post(id, 'resolve', { outcome: 'magic', summary: 'x' })).statusCode).toBe(400);
      expect((await post(UNKNOWN_ID, 'notes', { note: 'x' })).statusCode).toBe(404);
    });

    it('needs a reason note to close as a false positive', async () => {
      const { id } = await openOk();

      // Checked by the entity, not the schema: the detail still names the body field.
      const missing = await post(id, 'close', { reason: 'false_positive' });
      expect(missing.statusCode).toBe(400);
      expect(ApiErrorResponseSchema.parse(missing.json()).error).toMatchObject({
        code: 'VALIDATION_FAILED',
        details: [{ path: 'body.note' }],
      });
      const ok = await post(id, 'close', {
        reason: 'false_positive',
        note: 'Misfired',
      });
      expect(ok.json()).toMatchObject({ status: 'closed', closeReason: 'false_positive' });
    });
  });

  describe('GET /occurrences', () => {
    it('lists occurrences without history, filtered', async () => {
      await openOk({ cause: 'a' });
      const second = await openOk({ cause: 'b', severity: 'high' });

      const response = await app.inject({ url: `${BASE}?severity=high&limit=10` });

      expect(response.statusCode).toBe(200);
      const page = ListOccurrencesResponseSchema.parse(response.json());
      expect(page).toMatchObject({ total: 1, limit: 10, offset: 0 });
      expect(page.items[0]?.id).toBe(second.id);
      expect(page.items[0]).not.toHaveProperty('actions');
    });

    it('returns 400 for a bad filter and for a malformed id; 404 for an unknown id', async () => {
      expect((await app.inject({ url: `${BASE}?status=nope` })).statusCode).toBe(400);
      expect((await app.inject({ url: `${BASE}/not-a-uuid` })).statusCode).toBe(400);
      expect((await app.inject({ url: `${BASE}/${UNKNOWN_ID}` })).statusCode).toBe(404);
    });
  });
  describe('GET /occurrences/summary', () => {
    const none = { low: 0, medium: 0, high: 0, critical: 0 };

    it('counts every status by severity, zeros included', async () => {
      await openOk({ cause: 'a', severity: 'high' });
      await openOk({ cause: 'b', severity: 'high' });
      const assigned = await openOk({ cause: 'c', severity: 'critical' });
      await post(assigned.id, 'assign', { assignee: 'bruno' });
      const closed = await openOk({ cause: 'd', severity: 'low' });
      await post(closed.id, 'close', { reason: 'false_positive', note: 'Misfired' });

      const response = await app.inject({ url: `${BASE}/summary` });

      expect(response.statusCode).toBe(200);
      expect(OccurrencesSummarySchema.parse(response.json())).toEqual({
        byStatus: {
          open: { ...none, high: 2 },
          in_progress: { ...none, critical: 1 },
          resolved: none,
          closed: { ...none, low: 1 },
        },
      });
    });

    it('answers zeros when there are no occurrences', async () => {
      const response = await app.inject({ url: `${BASE}/summary` });

      expect(response.json()).toEqual({
        byStatus: { open: none, in_progress: none, resolved: none, closed: none },
      });
    });
  });
});
