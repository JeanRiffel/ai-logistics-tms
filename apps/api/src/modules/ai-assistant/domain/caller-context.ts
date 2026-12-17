import type { CallerContext } from '../../../shared/application/caller-context.js';

export type { CallerContext, CallerKind } from '../../../shared/application/caller-context.js';

/**
 * The most the assistant may ever do, whoever it acts for (ADR-009, decision 10). It only reads:
 * no write tool can be registered yet.
 */
export const ASSISTANT_PERMISSIONS: readonly string[] = [
  'carriers:read',
  'orders:read',
  'freight:read',
  'shipments:read',
  'tracking:read',
  'occurrences:read',
];

/** The assistant acting for `user`: never more than the user has, nor than it is granted. */
export function assistantCallerFor(user: CallerContext): CallerContext {
  return {
    callerId: 'ai-assistant',
    kind: 'ai_assistant',
    onBehalfOf: user.callerId,
    permissions: user.permissions.filter((p) => ASSISTANT_PERMISSIONS.includes(p)),
  };
}
