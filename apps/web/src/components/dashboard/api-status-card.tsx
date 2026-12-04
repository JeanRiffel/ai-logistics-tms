import { callApi } from '@/lib/api/load';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { getApiClient } from '@/lib/api/server';

export async function ApiStatusCard() {
  // Outside `callApi`: a configuration error must fail the request, not render as "Unreachable".
  const api = getApiClient();
  const result = await callApi('health.check', () => api.health.check());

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
              status={result.data.status === 'ok' ? 'Operational' : 'Degraded'}
              healthy={result.data.status === 'ok'}
            />
            <StatusRow
              label="Database"
              status={result.data.checks.database.status === 'up' ? 'Up' : 'Down'}
              healthy={result.data.checks.database.status === 'up'}
            />
            {/* The API omits deployment details in production. */}
            {result.data.version !== undefined && (
              <p className="text-xs text-muted-foreground">
                Version {result.data.version} · up {result.data.uptimeSeconds}s
              </p>
            )}
          </>
        ) : (
          <>
            <StatusRow label="API" status="Unreachable" healthy={false} />
            <p className="text-xs text-muted-foreground">{result.failure.message}</p>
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
