import { TriangleAlert } from 'lucide-react';
import type { ApiFailure } from '@/lib/api/public-error';
import { RetryButton } from './retry-button';

/** A read that failed. Shows only what `toApiFailure` allows, plus the request id for support. */
export function ErrorState({ failure }: { failure: ApiFailure }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-2 rounded-lg border border-destructive/40 px-4 py-10 text-center text-sm"
    >
      <TriangleAlert className="size-5 text-destructive" aria-hidden />
      <p className="font-medium">{failure.title}</p>
      <p className="text-muted-foreground">{failure.message}</p>
      {failure.requestId && (
        <p className="text-xs text-muted-foreground">Reference: {failure.requestId}</p>
      )}
      <RetryButton />
    </div>
  );
}
