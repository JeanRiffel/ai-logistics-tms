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
  /**
   * How long a report is reused. Concurrent callers also share the probe in flight, so a burst of
   * requests (`/health` is exempt from the rate limit) pings the database at most once per TTL.
   */
  cacheTtlMs?: number;
  now?: () => Date;
  uptime?: () => number;
}

export type CheckHealth = () => Promise<HealthReport>;

export function makeCheckHealth(deps: CheckHealthDeps): CheckHealth {
  const {
    database,
    version,
    probeTimeoutMs = 2_000,
    cacheTtlMs = 2_000,
    now = () => new Date(),
    uptime,
  } = deps;
  const getUptime = uptime ?? (() => process.uptime());

  let cached: HealthReport | undefined;
  let inFlight: Promise<HealthReport> | undefined;

  const check = async (): Promise<HealthReport> => {
    const databaseReport = await probe(() => database.ping(), probeTimeoutMs);
    return {
      status: databaseReport.status === 'up' ? 'ok' : 'degraded',
      version,
      uptimeSeconds: Math.round(getUptime()),
      checkedAt: now(),
      dependencies: { database: databaseReport },
    };
  };

  return () => {
    // A failed probe is cached too: an outage must not turn every request into a database ping.
    if (cached && now().getTime() - cached.checkedAt.getTime() < cacheTtlMs) {
      return Promise.resolve(cached);
    }
    inFlight ??= check()
      .then((report) => (cached = report))
      .finally(() => (inFlight = undefined));
    return inFlight;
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
