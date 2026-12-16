import type { Occurrence } from '@tms/shared';
import { describe, expect, it, vi } from 'vitest';
import { ApiClientError } from './api-client-error.js';
import { createApiClient } from './index.js';

const ID = '3f0c8a54-6a53-4a9b-9a1e-0d8f3f9a2b10';
const occurrence: Occurrence = {
  id: ID,
  shipmentId: ID,
  trackingEventId: null,
  type: 'delay',
  severity: 'high',
  cause: 'hub congestion',
  description: 'Stuck at the hub for two days',
  source: 'manual',
  status: 'open',
  assignee: null,
  resolution: null,
  closeReason: null,
  resolvedAt: null,
  closedAt: null,
  createdAt: '2026-01-10T12:00:00.000Z',
  updatedAt: '2026-01-10T12:00:00.000Z',
  actions: [
    {
      id: ID,
      kind: 'opened',
      actor: 'ana',
      note: null,
      fromStatus: null,
      toStatus: 'open',
      createdAt: '2026-01-10T12:00:00.000Z',
    },
  ],
};
const BASE = 'http://api.test/api/v1/occurrences';

function respond(body: unknown, status = 200) {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
  return { fetch, client: createApiClient({ baseUrl: 'http://api.test', fetch }) };
}

describe('occurrences resource', () => {
  it('lists with every filter', async () => {
    const { actions: _actions, ...summary } = occurrence;
    const page = { items: [summary], total: 1, limit: 20, offset: 40 };
    const { fetch, client } = respond(page);

    await expect(
      client.occurrences.list({
        shipmentId: ID,
        status: 'open',
        type: 'delay',
        severity: 'high',
        assignee: 'ana souza',
        limit: 20,
        offset: 40,
      }),
    ).resolves.toEqual(page);
    expect(fetch.mock.calls[0]?.[0]).toBe(
      `${BASE}?shipmentId=${ID}&status=open&type=delay&severity=high&assignee=ana+souza&limit=20&offset=40`,
    );
  });

  it('gets one occurrence with its history', async () => {
    const { fetch, client } = respond(occurrence);

    await expect(client.occurrences.get(ID)).resolves.toEqual(occurrence);
    expect(fetch.mock.calls[0]?.[0]).toBe(`${BASE}/${ID}`);
  });

  it('opens an occurrence', async () => {
    const { fetch, client } = respond(occurrence, 201);
    const body = {
      shipmentId: ID,
      type: 'delay' as const,
      severity: 'high' as const,
      cause: 'hub congestion',
      description: 'Stuck at the hub for two days',
      actor: 'ana',
    };

    await client.occurrences.open(body);

    expect(fetch.mock.calls[0]?.[0]).toBe(BASE);
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', body: JSON.stringify(body) });
  });

  it.each([
    ['assign', 'assign', { assignee: 'bruno', actor: 'ana' }],
    ['addNote', 'notes', { note: 'Called the carrier', actor: 'ana' }],
    ['resolve', 'resolve', { outcome: 'delivered', summary: 'Delivered late', actor: 'ana' }],
    ['close', 'close', { reason: 'resolved', actor: 'ana' }],
    ['reopen', 'reopen', { note: 'Customer says it is missing', actor: 'ana' }],
  ] as const)('%s posts to /%s', async (method, step, body) => {
    const { fetch, client } = respond(occurrence);

    // Each method takes its own body type; the table keeps them side by side.
    await (client.occurrences[method] as (id: string, body: object) => Promise<unknown>)(ID, body);

    expect(fetch.mock.calls[0]?.[0]).toBe(`${BASE}/${ID}/${step}`);
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', body: JSON.stringify(body) });
  });

  it('passes an invalid transition through as a business rule error', async () => {
    const { client } = respond(
      {
        error: {
          code: 'OCCURRENCE_INVALID_TRANSITION',
          message: 'A closed occurrence cannot be resolved',
          requestId: 'req-1',
        },
      },
      422,
    );

    const error = await client.occurrences
      .resolve(ID, { outcome: 'other', summary: 'x', actor: 'ana' })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiClientError);
    expect(error).toMatchObject({ status: 422, code: 'OCCURRENCE_INVALID_TRANSITION' });
  });

  it('rejects a response that breaks the contract', async () => {
    const { client } = respond({ ...occurrence, status: 'escalated' });

    await expect(client.occurrences.get(ID)).rejects.toThrow();
  });
});

describe('occurrences summary', () => {
  it('returns the counts by status and severity', async () => {
    const none = { low: 0, medium: 0, high: 0, critical: 0 };
    const summary = {
      byStatus: { open: { ...none, high: 2 }, in_progress: none, resolved: none, closed: none },
    };
    const { fetch, client } = respond(summary);

    await expect(client.occurrences.summary()).resolves.toEqual(summary);
    expect(fetch.mock.calls[0]?.[0]).toBe('http://api.test/api/v1/occurrences/summary');
  });
});
