import { EmptyState } from './empty-state';

/** Shown instead of a form the signed-in user cannot submit, when its address is opened. */
export function NotAllowed() {
  return (
    <EmptyState
      title="Not allowed"
      description="Your role does not include this action. Ask an administrator if you need it."
    />
  );
}
