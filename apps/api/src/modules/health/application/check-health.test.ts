import { describe, expect, it, vi } from 'vitest';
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

  describe('caching', () => {
    function setup(ping: () => Promise<void> = async () => {}) {
      let time = Date.parse('2026-01-01T00:00:00.000Z');
      const database = { ping: vi.fn(ping) };
      const checkHealth = makeCheckHealth({
        version: '1.0.0',
        uptime: () => 1,
        cacheTtlMs: 2_000,
        now: () => new Date(time),
        database,
      });
      return { checkHealth, database, advance: (ms: number) => (time += ms) };
    }

    it('shares one probe between concurrent callers', async () => {
      let release!: () => void;
      const { checkHealth, database } = setup(
        () => new Promise<void>((resolve) => (release = resolve)),
      );

      const calls = [checkHealth(), checkHealth(), checkHealth()];
      release();
      const reports = await Promise.all(calls);

      expect(database.ping).toHaveBeenCalledTimes(1);
      expect(reports.map((report) => report.status)).toEqual(['ok', 'ok', 'ok']);
    });

    it('reuses the report within the TTL and probes again after it', async () => {
      const { checkHealth, database, advance } = setup();

      await checkHealth();
      advance(1_999);
      await checkHealth();
      expect(database.ping).toHaveBeenCalledTimes(1);

      advance(1);
      await checkHealth();
      expect(database.ping).toHaveBeenCalledTimes(2);
    });

    it('caches a failed probe and recovers after the TTL', async () => {
      const { checkHealth, database, advance } = setup();
      database.ping.mockRejectedValueOnce(new Error('connection refused'));

      await expect(checkHealth()).resolves.toMatchObject({ status: 'degraded' });
      await expect(checkHealth()).resolves.toMatchObject({ status: 'degraded' });
      expect(database.ping).toHaveBeenCalledTimes(1);

      advance(2_000);
      await expect(checkHealth()).resolves.toMatchObject({ status: 'ok' });
      expect(database.ping).toHaveBeenCalledTimes(2);
    });
  });
});
