import type { FormState } from '@/lib/forms/form-state';

/**
 * Outcome of a submitted form. Both live regions are always in the page, so screen readers
 * announce the text when it appears.
 */
export function FormMessage({ state }: { state: FormState }) {
  return (
    <div>
      <p role="status" className="text-sm text-success">
        {state.status === 'success' && state.message}
      </p>
      <div role="alert" className="text-sm text-destructive">
        {state.status === 'error' && (
          <>
            <p>{state.message}</p>
            {state.requestId && <p className="text-xs">Reference: {state.requestId}</p>}
          </>
        )}
      </div>
    </div>
  );
}
