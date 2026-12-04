'use client';

import { Button } from '@/components/ui/button';

/**
 * Last resort for what a page does not handle: bugs and misconfiguration. Expected API failures
 * are rendered by the page or form itself (see `lib/api/load.ts`). The error's message is never
 * shown; its digest matches the entry in the server log.
 */
export default function AppError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <div
      role="alert"
      className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center"
    >
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      <p className="text-sm text-muted-foreground">This page could not be displayed.</p>
      {error.digest && <p className="text-xs text-muted-foreground">Reference: {error.digest}</p>}
      <Button type="button" variant="outline" onClick={() => retry()}>
        Try again
      </Button>
    </div>
  );
}
