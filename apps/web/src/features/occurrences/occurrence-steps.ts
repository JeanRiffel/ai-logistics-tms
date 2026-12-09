import type { ApiClient } from '@tms/api-client';
import {
  AddOccurrenceNoteRequestSchema,
  AssignOccurrenceRequestSchema,
  CloseOccurrenceRequestSchema,
  ReopenOccurrenceRequestSchema,
  ResolveOccurrenceRequestSchema,
  UuidSchema,
  type Occurrence,
} from '@tms/shared';
import { callApi } from '@/lib/api/load';
import {
  failedForm,
  invalidForm,
  readText,
  validateForm,
  type FormState,
} from '@/lib/forms/form-state';

export const OCCURRENCE_STEPS = [
  'assign',
  'note',
  'resolve',
  'close_resolved',
  'close_false_positive',
  'reopen',
] as const;
export type OccurrenceStep = (typeof OCCURRENCE_STEPS)[number];

/**
 * The steps the page offers in each status: the transition table of the API (specification
 * Occurrences 001). It only decides which forms are shown; the API still checks every step, and a
 * screen that is out of date gets its refusal.
 */
export const STEPS_BY_STATUS: Record<Occurrence['status'], readonly OccurrenceStep[]> = {
  open: ['assign', 'note', 'resolve', 'close_false_positive'],
  in_progress: ['assign', 'note', 'resolve', 'close_false_positive'],
  resolved: ['note', 'close_resolved'],
  closed: ['reopen'],
};

/** Shown after a step; `opened` on the new occurrence's page, read from `?done=opened`. */
export const DONE_MESSAGES: Record<OccurrenceStep | 'opened', string> = {
  opened: 'Occurrence opened.',
  assign: 'Owner assigned.',
  note: 'Note added.',
  resolve: 'Occurrence resolved.',
  close_resolved: 'Occurrence closed.',
  close_false_positive: 'Occurrence closed as a false positive.',
  reopen: 'Occurrence reopened.',
};

type Api = Pick<ApiClient, 'occurrences'>;

/** The part of a Zod schema `validateForm` uses. */
type Schema<T> = Parameters<typeof validateForm<T>>[0];

interface StepDefinition {
  /** Fields typed by the user. In the form each is named `<step>.<field>`. */
  fields: readonly string[];
  /** Values sent as they are, not typed. */
  fixed?: Record<string, string>;
  run(
    api: Api,
    id: string,
    input: Record<string, unknown>,
  ):
    | { ok: true; call: () => Promise<Occurrence> }
    | { ok: false; fieldErrors: Record<string, string>; formError: string | undefined };
}

const REQUIRED = 'This field is required.';

function define<T>(
  schema: Schema<T>,
  fields: readonly string[],
  send: (api: Api, id: string, body: T) => Promise<Occurrence>,
  options: { fixed?: Record<string, string>; required?: readonly string[] } = {},
): StepDefinition {
  return {
    fields,
    ...(options.fixed && { fixed: options.fixed }),
    run: (api, id, input) => {
      const result = validateForm(schema, input);
      const missing = (options.required ?? []).filter((field) => input[field] === undefined);
      if (result.ok && missing.length === 0) {
        return { ok: true, call: () => send(api, id, result.data) };
      }
      const fieldErrors = result.ok ? {} : result.fieldErrors;
      for (const field of missing) fieldErrors[field] ??= REQUIRED;
      return { ok: false, fieldErrors, formError: result.ok ? undefined : result.formError };
    },
  };
}

const STEP_DEFINITIONS: Record<OccurrenceStep, StepDefinition> = {
  assign: define(AssignOccurrenceRequestSchema, ['assignee', 'note'], (api, id, body) =>
    api.occurrences.assign(id, body),
  ),
  note: define(AddOccurrenceNoteRequestSchema, ['note'], (api, id, body) =>
    api.occurrences.addNote(id, body),
  ),
  resolve: define(ResolveOccurrenceRequestSchema, ['outcome', 'summary'], (api, id, body) =>
    api.occurrences.resolve(id, body),
  ),
  close_resolved: define(
    CloseOccurrenceRequestSchema,
    ['note'],
    (api, id, body) => api.occurrences.close(id, body),
    { fixed: { reason: 'resolved' } },
  ),
  // The contract documents that a false positive needs its reason as `note`. The API checks it too,
  // but its answer names the field without the `body.` prefix, so it would not land on the field.
  close_false_positive: define(
    CloseOccurrenceRequestSchema,
    ['note'],
    (api, id, body) => api.occurrences.close(id, body),
    { fixed: { reason: 'false_positive' }, required: ['note'] },
  ),
  reopen: define(ReopenOccurrenceRequestSchema, ['note'], (api, id, body) =>
    api.occurrences.reopen(id, body),
  ),
};

export type OccurrenceStepResult =
  | { ok: true; occurrenceId: string; step: OccurrenceStep }
  | {
      ok: false;
      state: FormState;
      /** The occurrence on screen no longer matches the stored one and must be read again. */
      stale: boolean;
    };

function isStep(value: string): value is OccurrenceStep {
  return (OCCURRENCE_STEPS as readonly string[]).includes(value);
}

/** `note` → `resolve.note`, so each form on the page gets only its own errors. */
function prefixed(step: OccurrenceStep, errors: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(errors).map(([key, value]) => [`${step}.${key}`, value]),
  );
}

/**
 * The logic of every handling step of an occurrence page. `actor` is the demo operator, supplied by
 * the server, never read from the form. Empty optional fields are left out of the request.
 */
export async function performOccurrenceStep(
  api: Api,
  formData: FormData,
  actor: string,
): Promise<OccurrenceStepResult> {
  const step = readText(formData, 'step');
  const id = UuidSchema.safeParse(readText(formData, 'id'));
  if (!isStep(step) || !id.success) {
    const message = 'This action could not be identified. Reload the page and try again.';
    return { ok: false, state: invalidForm({}, {}, message), stale: false };
  }

  const definition = STEP_DEFINITIONS[step];
  const values: Record<string, string> = {};
  const input: Record<string, unknown> = { ...definition.fixed, actor };
  for (const field of definition.fields) {
    const value = readText(formData, `${step}.${field}`);
    values[`${step}.${field}`] = value;
    if (value.trim() !== '') input[field] = value;
  }

  const parsed = definition.run(api, id.data, input);
  if (!parsed.ok) {
    return {
      ok: false,
      state: invalidForm(prefixed(step, parsed.fieldErrors), values, parsed.formError),
      stale: false,
    };
  }

  const result = await callApi(`occurrences.${step}`, parsed.call, 'write');
  if (!result.ok) {
    const state = failedForm(result.failure, values);
    // After any other failure, reading again would likely fail too and hide this message.
    const stale = ['conflict', 'business_rule', 'not_found'].includes(result.failure.kind);
    return {
      ok: false,
      state: { ...state, fieldErrors: prefixed(step, state.fieldErrors) },
      stale,
    };
  }

  return { ok: true, occurrenceId: result.data.id, step };
}
