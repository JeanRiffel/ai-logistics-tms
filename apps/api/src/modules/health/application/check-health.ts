/** Port: anything that can confirm the database is reachable. */
export interface DatabaseProbe {
  ping(): Promise<void>;
}

export interface DependencyReport {
  status: 'up' | 'down';
  latencyMs?: number;
}

export interface HealthReport {
  status: 'ok' | 'degraded';
  version: string;
  uptimeSeconds: number;
  checkedAt: Date;
  dependencies: { database: DependencyReport };
}

export interface CheckHealthDeps {
  database: DatabaseProbe;
  version: string;
  /** Upper bound for each dependency probe, so a hung dependency cannot hang the health check. */
  probeTimeoutMs?: number;
  now?: () => Date;
  uptime?: () => number;
}

export type CheckHealth = () => Promise<HealthReport>;

export function makeCheckHealth(deps: CheckHealthDeps): CheckHealth {
  const { database, version, probeTimeoutMs = 2_000, now = () => new Date(), uptime } = deps;
  const getUptime = uptime ?? (() => process.uptime());

  return async () => {
    const databaseReport = await probe(() => database.ping(), probeTimeoutMs);

    return {
      status: databaseReport.status === 'up' ? 'ok' : 'degraded',
      version,
      uptimeSeconds: Math.round(getUptime()),
      checkedAt: now(),
      dependencies: { database: databaseReport },
    };
  };
}

async function probe(check: () => Promise<void>, timeoutMs: number): Promise<DependencyReport> {
  const startedAt = performance.now();
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      check(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Probe timed out')), timeoutMs);
      }),
    ]);
    return { status: 'up', latencyMs: Math.round(performance.now() - startedAt) };
  } catch {
    return { status: 'down' };
  } finally {
    clearTimeout(timer);
  }
}
