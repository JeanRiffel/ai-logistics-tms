import type { HealthCheckResponse } from '@tms/api-client';
import { describeApiFailure } from '@/lib/api/public-error';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { getApiClient } from '@/lib/api/server';

type HealthResult = { ok: true; health: HealthCheckResponse } | { ok: false; reason: string };

async function loadHealth(): Promise<HealthResult> {
  // Outside the try: a configuration error must fail the request, not render as "Unreachable".
  const api = getApiClient();
  try {
    return { ok: true, health: await api.health.check() };
  } catch (error) {
    // Detailed error stays in server logs; only a generic reason reaches the browser.
    console.error('Failed to load API health', error);
    return { ok: false, reason: describeApiFailure(error) };
  }
}

export async function ApiStatusCard() {
  const result = await loadHealth();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Platform status</CardTitle>
        <CardDescription>Live health report from the API.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {result.ok ? (
          <>
            <StatusRow
              label="API"
              status={result.health.status === 'ok' ? 'Operational' : 'Degraded'}
              healthy={result.health.status === 'ok'}
            />
            <StatusRow
              label="Database"
              status={result.health.checks.database.status === 'up' ? 'Up' : 'Down'}
              healthy={result.health.checks.database.status === 'up'}
            />
            {/* The API omits deployment details in production. */}
            {result.health.version !== undefined && (
              <p className="text-xs text-muted-foreground">
                Version {result.health.version} · up {result.health.uptimeSeconds}s
              </p>
            )}
          </>
        ) : (
          <>
            <StatusRow label="API" status="Unreachable" healthy={false} />
            <p className="text-xs text-muted-foreground">{result.reason}</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function StatusRow({
  label,
  status,
  healthy,
}: {
  label: string;
  status: string;
  healthy: boolean;
}) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted-foreground">{label}</span>
      <Badge variant={healthy ? 'secondary' : 'destructive'} className="gap-1.5">
        <span
          className={
            healthy ? 'size-1.5 rounded-full bg-success' : 'size-1.5 rounded-full bg-white'
          }
          aria-hidden
        />
        {status}
      </Badge>
    </div>
  );
}

export function ApiStatusCardSkeleton() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Platform status</CardTitle>
        <CardDescription>Live health report from the API.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-3 w-1/2" />
      </CardContent>
    </Card>
  );
}
