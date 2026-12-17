import { describe, expect, it } from 'vitest';
import { callerWith, CALLER } from '../../../testing/callers.js';
import { ASSISTANT_PERMISSIONS, assistantCallerFor } from './caller-context.js';

describe('the assistant as a caller', () => {
  it('acts for the user, reading only, whatever the user may change', () => {
    expect(assistantCallerFor(CALLER)).toEqual({
      callerId: 'ai-assistant',
      kind: 'ai_assistant',
      onBehalfOf: CALLER.callerId,
      permissions: ASSISTANT_PERMISSIONS,
    });
  });

  it('never exceeds its user', () => {
    expect(assistantCallerFor(callerWith('orders:read')).permissions).toEqual(['orders:read']);
  });
});
