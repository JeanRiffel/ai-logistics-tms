#!/usr/bin/env node
// Execution Runner, first increment: --dry-run only. It reads the protocol state and reports what it
// would do; it starts no Claude Code session and writes nothing.
// See docs/engineering/autonomous-execution-runner-proposal.md.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

import * as state from './state.mjs';
import * as store from './store.mjs';

const USAGE = `Usage: node tools/agent/runner.mjs --dry-run [--cards 64,72] [--claude <path>]
  --dry-run   required: real execution is not implemented yet
  --cards     start a new run restricted to these cards (naming them authorizes them)
  --claude    Claude Code executable (default: CLAUDE_BIN, then "claude" on the PATH)`;

// Approved by the user: a headless session cannot do the manual browser check.
export const SYSTEM_PROMPT =
  'This session was started by the Execution Runner and nobody is watching it. A card that changes ' +
  'what the web application shows must not move to Review without a browser check: if you cannot ' +
  'do that check, block the card with --kind external.';

export const probeVersion = (command) => {
  try {
    return execFileSync(command, ['--version'], {
      encoding: 'utf8',
      timeout: 15_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .trim()
      .split('\n')[0];
  } catch {
    return null;
  }
};

function preflight({ dir, config, claude, probe, now }) {
  const checks = [claude, 'git', 'gh', 'pnpm', 'docker'].map((command) => {
    const version = probe(command);
    return { name: command, ok: version !== null, detail: version ?? 'not found' };
  });
  const git = store.gitSnapshot(dir, config, now);
  checks.push({
    name: 'git state',
    ok: git !== null,
    detail: git ? `branch ${git.branch}, ${git.dirty.length} uncommitted path(s)` : 'unreadable',
  });
  return { checks, git };
}

/** Decides what the runner would do now: `start`, `resume` or `stop`, with the reason. */
export function decide({ dir, run, git, cards, config, now }) {
  const stop = (reason, extra = {}) => ({ action: 'stop', reason, ...extra });
  if (existsSync(join(dir, '.agent', 'stop'))) return stop('stop file .agent/stop is present');

  if (state.isUnfinished(run)) {
    if (cards.length > 0) {
      return stop(`run ${run.runId} is unfinished; resume or abort it before naming new cards`);
    }
    const next = state.nextAction(run);
    if (next.action !== 'continue') {
      return stop(`run is ${next.action}: ${next.reason ?? 'no reason recorded'}`, {
        questions: next.questions,
      });
    }
    try {
      // Rehearsed on a copy: a new session could not take over a lease that is still fresh.
      state.claim(structuredClone(run), {
        sessionId: 'runner-rehearsal',
        now,
        leaseMinutes: config.run.leaseMinutes,
      });
    } catch (error) {
      return stop(error.message);
    }
    return {
      action: 'resume',
      reason: `run ${run.runId}: card #${next.card} is ${next.cardStatus}`,
      prompt: '/run-ready-cards resume',
    };
  }

  if (cards.length === 0) {
    return stop('no unfinished run; name the cards of a new one with --cards');
  }
  if (!git || git.dirty.length > 0) return stop('a new run needs a clean working tree');
  return {
    action: 'start',
    reason: `new run for card(s) ${cards.map((n) => `#${n}`).join(' ')}`,
    prompt: `/run-ready-cards ${cards.join(' ')}`,
  };
}

export function sessionArgs({ prompt, sessionId, config }) {
  const { runner } = config;
  return [
    '-p',
    prompt,
    '--session-id',
    sessionId,
    '--model',
    runner.model,
    '--output-format',
    'json',
    '--max-budget-usd',
    String(runner.maxBudgetUsdPerSession),
    '--permission-mode',
    runner.permissionMode,
    '--append-system-prompt',
    SYSTEM_PROMPT,
    '--allowedTools',
    ...runner.allowedTools,
    '--disallowedTools',
    ...runner.disallowedTools,
  ];
}

const quote = (arg) => (/^[\w./:=-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`);

export function execute(
  argv,
  { env = process.env, now = new Date().toISOString(), probe = probeVersion } = {},
) {
  const { values } = parseArgs({
    args: argv,
    options: {
      'dry-run': { type: 'boolean' },
      cards: { type: 'string' },
      claude: { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) return { output: USAGE, exitCode: 0 };
  if (!values['dry-run']) {
    throw new state.ProtocolError(`only --dry-run is implemented\n${USAGE}`);
  }
  const cards = (values.cards?.split(',') ?? []).map((value) => {
    const number = Number(value.trim().replace('#', ''));
    if (!Number.isInteger(number) || number <= 0) {
      throw new state.ProtocolError('--cards takes card numbers separated by commas');
    }
    return number;
  });

  const dir = store.projectDir(env);
  const config = store.loadConfig();
  if (cards.length > config.run.maxCards) {
    throw new state.ProtocolError(`at most ${config.run.maxCards} cards per run`);
  }
  const claude = values.claude ?? env.CLAUDE_BIN ?? 'claude';
  const run = store.readRun(dir);
  const { checks, git } = preflight({ dir, config, claude, probe, now });
  const decision = decide({ dir, run, git, cards, config, now });
  const ready = checks.every((check) => check.ok);

  const { runner } = config;
  const lines = [
    'Execution Runner (dry run: no session started, nothing written)',
    '',
    'Preflight:',
    ...checks.map((c) => `  ${c.ok ? 'ok  ' : 'FAIL'} ${c.name}: ${c.detail}`),
    '',
    `Decision: ${decision.action} (${decision.reason})`,
    ...(decision.questions ?? []).map((q) => `  #${q.card} (${q.kind}): ${q.question}`),
    '',
    `Limits: ${runner.maxSessions} sessions, US$ ${runner.maxBudgetUsdPerSession} per session, ` +
      `US$ ${runner.maxBudgetUsdPerRun} per run, ${runner.sessionTimeoutMinutes} min per session`,
  ];
  if (decision.prompt) {
    const args = sessionArgs({ prompt: decision.prompt, sessionId: randomUUID(), config });
    lines.push('', 'Command it would run:', `  ${[claude, ...args].map(quote).join(' ')}`);
    if (!ready) lines.push('', 'A real run would be refused: fix the failed preflight checks.');
  }
  return { output: lines.join('\n'), exitCode: ready ? 0 : 1 };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const { output, exitCode } = execute(process.argv.slice(2));
    process.stdout.write(`${output}\n`);
    process.exitCode = exitCode;
  } catch (error) {
    process.stderr.write(`error: ${error.message}\n`);
    process.exitCode = 1;
  }
}
