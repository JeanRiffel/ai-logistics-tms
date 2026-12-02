import type { ZodType } from 'zod';
import type { CallerContext } from '../domain/caller-context.js';
import type { EvidenceRef } from '../domain/evidence.js';

/** Declared in code, never by the model and never derived from arguments. */
export type ToolEffect = 'read' | 'write_low' | 'write_sensitive';

export interface ToolOutcome<Output> {
  data: Output;
  evidence: EvidenceRef[];
}

/**
 * A typed adapter over one public module API. The only thing the model may invoke.
 * `execute` receives arguments already validated against `input`.
 */
// `any` defaults: a registry stores tools with different argument types (parameter variance).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface Tool<Input = any, Output = any> {
  /** Stable, `<area>.<verb_noun>`, for example `shipments.get`. */
  name: string;
  /** Shown to the model. */
  description: string;
  input: ZodType<Input>;
  output: ZodType<Output>;
  effect: ToolEffect;
  /** Permission the caller must hold. */
  requires: string;
  execute(input: Input, caller: CallerContext): Promise<ToolOutcome<Output>>;
}

export interface ToolError {
  /** The module's error code when there is one (`NOT_FOUND`, `SHIPMENT_INVALID_TRANSITION`…). */
  code: string;
  message: string;
  details?: { path: string; message: string }[] | undefined;
}

/** What the orchestrator (and the model) gets back. Never throws, never leaks internals. */
export type ToolResult =
  { ok: true; data: unknown; evidence: EvidenceRef[] } | { ok: false; error: ToolError };

export type ToolInvocationOutcome =
  'ok' | 'unknown_tool' | 'invalid_arguments' | 'denied' | 'business_error' | 'failed';

/** Metadata of one invocation, handed to the audit sink. */
export interface ToolInvocationRecord {
  tool: string;
  callerId: string;
  callerKind: CallerContext['kind'];
  onBehalfOf: string | null;
  /** `null` when the tool is unknown. */
  effect: ToolEffect | null;
  /** Validated arguments; `null` when they were not valid or the tool is unknown. */
  arguments: unknown;
  outcome: ToolInvocationOutcome;
  errorCode: string | null;
  evidence: EvidenceRef[];
  at: Date;
  durationMs: number;
}

/** Port: where invocation records go. A persistent adapter arrives with the audit trail. */
export interface ToolAuditSink {
  record(entry: ToolInvocationRecord): Promise<void>;
}

/** Provider-neutral description of a tool, ready to hand to any language model adapter. */
export interface ToolDescriptor {
  name: string;
  description: string;
  effect: ToolEffect;
  /** JSON Schema of the arguments. */
  inputSchema: Record<string, unknown>;
}
