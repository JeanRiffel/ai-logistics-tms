#!/usr/bin/env node
// Claude Code hook adapter of the execution protocol (registered in .claude/settings.json).
// Hooks recover and protect state; none of them starts a session or writes the narrative handoff.
// A hook failure must never break a session, so errors are reported and the process exits 0.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { RUNNER_MARK, runnerRefusal } from './policy.mjs';
import { isUnfinished, nextAction } from './state.mjs';
import * as store from './store.mjs';

const CLI = 'node tools/agent/cli.mjs';

// `git`, optionally followed by global options such as `-C <dir>` or `-c <key=value>`.
const git = (subcommand) =>
  String.raw`\bgit(?:\s+(?:-[Cc]\s+\S+|--[\w-]+(?:=\S+)?))*\s+${subcommand}\b`;
// Arguments of the same simple command.
const REST = String.raw`[^;&|\n]*`;
const END = String.raw`(?=[\s=;&|"']|$)`;
const rule = (reason, ...parts) => [new RegExp(parts.join('')), reason];

const FORBIDDEN_COMMANDS = [
  rule('merging pull requests', String.raw`\bgh\b`, REST, String.raw`\bpr\s+merge\b`),
  rule(
    'merging through the GitHub API',
    String.raw`\bgh\b`,
    REST,
    String.raw`\bapi\b`,
    REST,
    '/merge',
  ),
  rule(
    'force-pushing',
    git('push'),
    REST,
    String.raw`\s["']?(?:--force(?:-with-lease)?|--mirror|-[a-zA-Z]*f[a-zA-Z]*|\+\S+)`,
    END,
  ),
  rule('deleting a remote branch', git('push'), REST, String.raw`\s["']?(?:--delete|-d|:\S+)`, END),
  rule('pushing to main', git('push'), REST, String.raw`(?:[\s:"'+]|refs/heads/)main(?![\w/-])`),
  rule('bypassing the Git hooks', git('(?:commit|push)'), REST, String.raw`\s--no-verify\b`),
  rule('bypassing the Git hooks', git('commit'), REST, String.raw`\s-[a-zA-Z]*n[a-zA-Z]*`, END),
  rule('bypassing the Git hooks', String.raw`\bgit\b`, REST, String.raw`core\.hooksPath`),
];

/** Returns why a tool call is forbidden during an unattended run, or null. */
export function forbiddenReason(toolName, toolInput = {}, run) {
  if (toolName === 'Bash') {
    const hit = FORBIDDEN_COMMANDS.find(([pattern]) => pattern.test(toolInput.command ?? ''));
    return hit ? hit[1] : null;
  }
  if (/trelloWriteCard$/.test(toolName)) {
    const { action, listId = '' } = toolInput;
    const id = (value) => String(value).split('/').pop();
    if (action === 'move' && id(listId) === id(run.trello.doneListId))
      return 'moving cards to Done';
    if (action === 'archive' || action === 'mark_done') return `the card action "${action}"`;
  }
  return null;
}

function describe(run, input, mine) {
  const next = nextAction(run);
  const lines = [
    `Execution run ${run.runId} is ${run.status} (docs/engineering/autonomous-execution-protocol.md).`,
    `State: ${JSON.stringify(next)}`,
  ];
  const sameSession = mine && (input.source === 'compact' || input.source === 'resume');
  if (sameSession && next.action === 'continue') {
    lines.push(
      'This session owns the run. Re-read .claude/skills/run-ready-cards/SKILL.md, verify the state ' +
        'against Git, GitHub and Trello, then continue where it stopped.',
    );
  } else {
    lines.push(
      mine ? 'This session owns the run.' : 'This session does NOT own the run.',
      'Do not work on it unless the user asks to continue it (/run-ready-cards resume). For any ' +
        'other request, leave the run, its branch and HANDOFF.md alone and say that it exists.',
    );
    if (!mine && run.owner) {
      lines.push(
        `Last owner: session ${run.owner.sessionId}, last activity ${run.owner.heartbeatAt}; ` +
          `\`${CLI} claim\` refuses while that lease is fresh.`,
      );
    }
  }
  lines.push(`Details: \`${CLI} status\` and HANDOFF.md.`);
  return lines.join('\n');
}

const deny = (reason) => ({
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: reason,
  },
});

export function handle(input, { env = process.env, now = new Date().toISOString() } = {}) {
  const dir = store.projectDir(env);
  const event = input.hook_event_name;
  // A runner session is guarded before the run state is read: no state of the run lifts it.
  if (event === 'PreToolUse' && env[RUNNER_MARK]) {
    const config = store.loadConfig();
    const reason = runnerRefusal(input.tool_name, input.tool_input, { dir, config });
    return reason
      ? deny(
          `Runner session: ${reason}. Do not work around it; if the card needs it, block the card ` +
            `with \`${CLI} block --kind external\`.`,
        )
      : null;
  }
  const run = store.readRun(dir);
  const context = (text) => ({
    hookSpecificOutput: { hookEventName: event, additionalContext: text },
  });

  if (event === 'SessionStart') {
    if (isUnfinished(run)) {
      return context(describe(run, input, run.owner?.sessionId === input.session_id));
    }
    if (existsSync(join(dir, 'HANDOFF.md'))) {
      return context(
        'A local HANDOFF.md exists. If this task continues earlier work, read it and verify it ' +
          'against the repository before acting (CLAUDE.md, "Session handoff").',
      );
    }
    return null;
  }

  // Everything below only concerns the session that is executing a run.
  if (!isUnfinished(run) || !run.owner || run.owner.sessionId !== input.session_id) return null;
  const config = store.loadConfig();

  if (event === 'PreToolUse') {
    if (run.status !== 'active') return null;
    const reason = forbiddenReason(input.tool_name, input.tool_input, run);
    if (!reason) return null;
    return deny(
      `An execution run is active: ${reason} needs the user. Record it with ` +
        `\`${CLI} block\` or pause the run first if the user asked for it.`,
    );
  }

  const persist = (change) =>
    store.withLock(dir, () => {
      const fresh = store.readRun(dir);
      fresh.updatedAt = now;
      change(fresh);
      fresh.git = store.gitSnapshot(dir, config, now);
      store.writeRun(dir, fresh, { command: `hook:${event}` });
      store.writeHandoffBlock(dir, fresh);
    });

  if (event === 'PreCompact') {
    persist((r) => {
      r.owner.heartbeatAt = now;
    });
    // Plain stdout of PreCompact becomes instructions for the compaction summary.
    return (
      `Keep in the summary: execution run ${run.runId} is in progress, owned by this session; ` +
      `state ${JSON.stringify(nextAction(run))}; read it again with \`${CLI} status\`.`
    );
  }

  if (event === 'SessionEnd') {
    persist((r) => {
      r.owner = null;
    });
    return null;
  }

  if (event === 'Stop') {
    store.withLock(dir, () => {
      const fresh = store.readRun(dir);
      fresh.owner.heartbeatAt = now;
      store.writeRun(dir, fresh);
    });
    const next = nextAction(run);
    // One nudge per turn: never trap a session that has a reason to stop.
    if (next.action !== 'continue' || input.stop_hook_active) return null;
    return {
      decision: 'block',
      reason:
        `The execution run still has work: card #${next.card} (${next.cardStatus}, step ` +
        `${next.step ?? 'not started'}). Continue it. If you cannot, record why with ` +
        `\`${CLI} block\`; if the user asked you to stop or do something else, \`${CLI} pause\`.`,
    };
  }
  return null;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const output = handle(JSON.parse(readFileSync(0, 'utf8')));
    if (output) {
      process.stdout.write(typeof output === 'string' ? output : JSON.stringify(output));
    }
  } catch (error) {
    process.stderr.write(`execution protocol hook failed: ${error.message}\n`);
    // Unattended sessions fail closed. Every event gets this; only PreToolUse acts on it.
    if (process.env[RUNNER_MARK]) {
      process.stdout.write(JSON.stringify(deny('the guard of this runner session failed')));
    }
  }
}
