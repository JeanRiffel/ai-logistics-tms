import { describe, expect, it } from 'vitest';
import { makeCheckHealth } from './check-health.js';

const fixedDeps = {
  version: '1.0.0',
  now: () => new Date('2026-01-01T00:00:00.000Z'),
  uptime: () => 41.6,
};

describe('checkHealth', () => {
  it('reports ok when the database answers', async () => {
    const checkHealth = makeCheckHealth({ ...fixedDeps, database: { ping: async () => {} } });

    await expect(checkHealth()).resolves.toMatchObject({
      status: 'ok',
      version: '1.0.0',
      uptimeSeconds: 42,
      checkedAt: new Date('2026-01-01T00:00:00.000Z'),
      dependencies: { database: { status: 'up' } },
    });
  });

  it('reports degraded when the database probe exceeds its timeout', async () => {
    const checkHealth = makeCheckHealth({
      ...fixedDeps,
      probeTimeoutMs: 10,
      database: { ping: () => new Promise(() => {}) },
    });

    await expect(checkHealth()).resolves.toMatchObject({
      status: 'degraded',
      dependencies: { database: { status: 'down' } },
    });
  });
});
