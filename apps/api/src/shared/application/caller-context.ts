export type CallerKind = 'user' | 'ai_assistant' | 'integration' | 'system';

/**
 * Who is making a call and what they may do. A small plain type owned by the application layer
 * (see docs/architecture/authentication-authorization-readiness.md §4): no HTTP or token types.
 * Authentication does not exist yet; whatever it becomes only has to build this value.
 */
export interface CallerContext {
  callerId: string;
  /** Display name of a signed-in user. */
  name?: string | undefined;
  kind: CallerKind;
  /** For `ai_assistant`: the human it acts for. */
  onBehalfOf?: string | undefined;
  /** Granted permissions, named `<area>:<operation>` (for example `orders:read`). */
  permissions: readonly string[];
}
