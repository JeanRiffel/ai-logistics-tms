import { z } from 'zod';
import { ApplicationError } from '../../../shared/errors/application-error.js';
import type { CallerContext } from '../domain/caller-context.js';
import type {
  Tool,
  ToolAuditSink,
  ToolDescriptor,
  ToolError,
  ToolInvocationOutcome,
  ToolResult,
} from './tool.js';

const TOOL_NAME = /^[a-z][a-z0-9]*\.[a-z][a-z0-9_]*$/;
/** Longest tool name echoed to the model or recorded in the audit trail. */
const MAX_TOOL_NAME_LENGTH = 64;

const DEFAULT_CODES: Record<ApplicationError['kind'], string> = {
  validation: 'VALIDATION_FAILED',
  unauthorized: 'UNAUTHORIZED',
  forbidden: 'FORBIDDEN',
  not_found: 'NOT_FOUND',
  conflict: 'CONFLICT',
  business_rule: 'BUSINESS_RULE_VIOLATION',
  rate_limited: 'RATE_LIMITED',
};

export interface ToolCall {
  name: string;
  /** Untrusted: comes from the model. */
  arguments: unknown;
}

export interface ToolRegistry {
  /** Every registered tool, in registration order. */
  describe(): ToolDescriptor[];
  /** Runs one call: lookup → validate → authorize → execute → validate output. Never throws. */
  execute(call: ToolCall, caller: CallerContext): Promise<ToolResult>;
}

export interface ToolRegistryDeps {
  tools: readonly Tool[];
  audit: ToolAuditSink;
  now: () => Date;
}

/**
 * Registration is explicit and checked once, at composition: a malformed or unclassified tool
 * stops the application from starting rather than failing at call time.
 * Only `read` tools are accepted until human approval and a persistent audit trail exist.
 */
export function createToolRegistry({ tools, audit, now }: ToolRegistryDeps): ToolRegistry {
  const byName = new Map<string, Tool>();
  for (const tool of tools) {
    if (!TOOL_NAME.test(tool.name)) {
      throw new Error(`Tool name '${tool.name}' must look like 'area.verb_noun'`);
    }
    if (byName.has(tool.name)) throw new Error(`Tool '${tool.name}' is registered twice`);
    if (tool.description.trim() === '') throw new Error(`Tool '${tool.name}' has no description`);
    if (tool.requires.trim() === '') throw new Error(`Tool '${tool.name}' declares no permission`);
    if (tool.effect !== 'read') {
      throw new Error(
        `Tool '${tool.name}' has effect '${String(tool.effect)}': only read tools can be registered yet`,
      );
    }
    byName.set(tool.name, tool);
  }

  return {
    describe() {
      return [...byName.values()].map((tool) => ({
        name: tool.name,
        description: tool.description,
        effect: tool.effect,
        inputSchema: z.toJSONSchema(tool.input) as Record<string, unknown>,
      }));
    },

    async execute(call, caller) {
      const startedAt = now();
      const tool = byName.get(call.name);
      // The name comes from the model: echo it only when it looks like a tool name, record at most
      // MAX_TOOL_NAME_LENGTH characters of it.
      const wellFormedName =
        typeof call.name === 'string' &&
        call.name.length <= MAX_TOOL_NAME_LENGTH &&
        TOOL_NAME.test(call.name);
      const recordedName = String(call.name).slice(0, MAX_TOOL_NAME_LENGTH);
      let validArguments: unknown = null;
      let outcome: ToolInvocationOutcome;
      let result: ToolResult;

      if (!tool) {
        outcome = 'unknown_tool';
        result = failure(
          'UNKNOWN_TOOL',
          wellFormedName
            ? `There is no tool named '${call.name}'`
            : 'There is no tool with that name',
        );
      } else {
        const parsed = tool.input.safeParse(call.arguments);
        if (!parsed.success) {
          outcome = 'invalid_arguments';
          result = {
            ok: false,
            error: {
              code: 'INVALID_ARGUMENTS',
              message: `Invalid arguments for '${tool.name}'`,
              details: parsed.error.issues.map((issue) => ({
                path: issue.path.join('.'),
                message: issue.message,
              })),
            },
          };
        } else if (caller.kind === 'ai_assistant' && !caller.onBehalfOf?.trim()) {
          // The assistant only ever acts for a human; without one it has no authority at all.
          validArguments = parsed.data;
          outcome = 'denied';
          result = failure('FORBIDDEN', 'The assistant must act on behalf of a user');
        } else if (!caller.permissions.includes(tool.requires)) {
          validArguments = parsed.data;
          outcome = 'denied';
          result = failure('FORBIDDEN', `Missing permission '${tool.requires}'`);
        } else {
          validArguments = parsed.data;
          ({ outcome, result } = await run(tool, parsed.data, caller));
        }
      }

      await record();
      return result;

      async function record() {
        try {
          await audit.record({
            tool: recordedName,
            callerId: caller.callerId,
            callerKind: caller.kind,
            onBehalfOf: caller.onBehalfOf ?? null,
            effect: tool?.effect ?? null,
            arguments: validArguments,
            outcome,
            errorCode: result.ok ? null : result.error.code,
            evidence: result.ok ? result.evidence : [],
            at: startedAt,
            durationMs: now().getTime() - startedAt.getTime(),
          });
        } catch {
          // A failing audit sink must not block a read. State-changing tools must fail closed
          // (audit before effect); they are not registrable yet.
        }
      }
    },
  };
}

async function run(
  tool: Tool,
  args: unknown,
  caller: CallerContext,
): Promise<{ outcome: ToolInvocationOutcome; result: ToolResult }> {
  try {
    const { data, evidence } = await tool.execute(args, caller);
    const checked = tool.output.safeParse(data);
    if (!checked.success) {
      return {
        outcome: 'failed',
        result: failure('INVALID_TOOL_OUTPUT', `Tool '${tool.name}' returned an invalid result`),
      };
    }
    return { outcome: 'ok', result: { ok: true, data: checked.data, evidence } };
  } catch (error) {
    if (error instanceof ApplicationError) {
      const toolError: ToolError = {
        code: error.code ?? DEFAULT_CODES[error.kind],
        message: error.message,
        details: error.details,
      };
      return { outcome: 'business_error', result: { ok: false, error: toolError } };
    }
    // Details stay out of the model's context: no messages, stacks or SQL.
    return {
      outcome: 'failed',
      result: failure('TOOL_FAILED', `Tool '${tool.name}' failed unexpectedly`),
    };
  }
}

function failure(code: string, message: string): ToolResult {
  return { ok: false, error: { code, message } };
}
