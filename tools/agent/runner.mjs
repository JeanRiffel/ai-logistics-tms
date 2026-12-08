#!/usr/bin/env node
// Execution Runner: reads the protocol state and starts headless Claude Code sessions (loop.mjs).
// With --dry-run it only reports what it would do: no session, nothing written.
// See docs/engineering/autonomous-execution-runner-proposal.md.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { EXIT, runLoop } from './loop.mjs';
import { RUNNER_MARK } from './policy.mjs';
import { launchSession } from './session.mjs';
import * as state from './state.mjs';
import * as store from './store.mjs';

const USAGE = `Usage: node tools/agent/runner.mjs [--dry-run] [--cards 64,72] [--claude <path>]
  --dry-run   report what would happen; start no session, write nothing
  --cards     start a new run restricted to these cards (naming them authorizes them)
  --claude    Claude Code executable (default: CLAUDE_BIN, then "claude" on the PATH)`;

// Approved by the user: a headless session cannot do the manual browser check.
export const SYSTEM_PROMPT =
  'This session was started by the Execution Runner and nobody is watching it. A card that changes ' +
  'what the web application shows must not move to Review without a browser check: if you cannot ' +
  'do that check, block the card with --kind external. A guard refuses what is not on its list: ' +
  'write plain commands (no $(...), variables, redirections to files, cd or environment ' +
  'prefixes), commit with -m, push only with `git push -u origin <type>/<name>`, and pass --only ' +
  'with the card numbers to `init`.';

const HOOK = fileURLToPath(new URL('./hook.mjs', import.meta.url));

// Registered by the runner itself, so that the guard does not depend on the project settings.
const GUARD_SETTINGS = JSON.stringify({
  hooks: {
    PreToolUse: [
      {
        matcher: 'Bash|Edit|Write|NotebookEdit|mcp__.*',
        hooks: [{ type: 'command', command: `node "${HOOK}"`, timeout: 15 }],
      },
    ],
  },
});

/** Output of a read-only command, or null if it is missing or fails. */
export const probeCommand = (command, args = ['--version']) => {
  try {
    return execFileSync(command, args, {
      encoding: 'utf8',
      timeout: 60_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
};

const loggedIn = (output) => {
  try {
    return JSON.parse(output).loggedIn === true;
  } catch {
    return false;
  }
};

// None of these starts a session or calls a model.
function preflight({ dir, config, claude, probe, now }) {
  const check = (name, command, args, accept, failure) => {
    const output = probe(command, args);
    const ok = output !== null && accept(output);
    const found = args ? 'available' : output?.split('\n')[0];
    return { name, ok, detail: ok ? found : failure };
  };
  const any = () => true;
  const version = (command) => check(command, command, undefined, any, 'not found');
  const checks = [
    ...[claude, 'git', 'gh', 'pnpm', 'docker'].map(version),
    check('claude login', claude, ['auth', 'status'], loggedIn, 'not logged in'),
    check('gh login', 'gh', ['auth', 'status'], any, 'not logged in'),
    check('docker daemon', 'docker', ['info'], any, 'not reachable'),
    check(
      'Trello connector',
      claude,
      ['mcp', 'list'],
      (output) => /^claude\.ai Trello: .*✔ Connected/m.test(output),
      'not connected',
    ),
  ];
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
  const stop = (reason, exitCode = EXIT.failed, extra = {}) => ({
    action: 'stop',
    reason,
    exitCode,
    ...extra,
  });
  if (existsSync(join(dir, '.agent', 'stop'))) {
    return stop('stop file .agent/stop is present', EXIT.done);
  }

  if (state.isUnfinished(run)) {
    if (cards.length > 0) {
      return stop(`run ${run.runId} is unfinished; resume or abort it before naming new cards`);
    }
    const next = state.nextAction(run);
    if (next.action !== 'continue') {
      return stop(`run is ${next.action}: ${next.reason ?? 'no reason recorded'}`, EXIT.needsUser, {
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
    return stop('no unfinished run; name the cards of a new one with --cards', EXIT.done);
  }
  if (!git || git.dirty.length > 0) return stop('a new run needs a clean working tree');
  return {
    action: 'start',
    reason: `new run for card(s) ${cards.map((n) => `#${n}`).join(' ')}`,
    prompt: `/run-ready-cards ${cards.join(' ')}`,
  };
}

export function sessionArgs({
  prompt,
  sessionId,
  config,
  budgetUsd = config.runner.maxBudgetUsdPerSession,
}) {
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
    String(budgetUsd),
    '--permission-mode',
    runner.permissionMode,
    '--append-system-prompt',
    SYSTEM_PROMPT,
    '--settings',
    GUARD_SETTINGS,
    '--allowedTools',
    ...runner.allowedTools,
    '--disallowedTools',
    ...runner.disallowedTools,
  ];
}

const quote = (arg) => (/^[\w./:=-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`);

export async function execute(
  argv,
  {
    env = process.env,
    now = new Date().toISOString(),
    probe = probeCommand,
    launch = launchSession,
    log = (line) => process.stdout.write(`${line}\n`),
    config = store.loadConfig(),
    clock,
  } = {},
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
  const cards = (values.cards?.split(',') ?? []).map((value) => {
    const number = Number(value.trim().replace('#', ''));
    if (!Number.isInteger(number) || number <= 0) {
      throw new state.ProtocolError('--cards takes card numbers separated by commas');
    }
    return number;
  });

  const dir = store.projectDir(env);
  if (cards.length > config.run.maxCards) {
    throw new state.ProtocolError(`at most ${config.run.maxCards} cards per run`);
  }
  const claude = values.claude ?? env.CLAUDE_BIN ?? 'claude';
  if (!values['dry-run']) {
    if (env[RUNNER_MARK]) {
      throw new state.ProtocolError('a runner session cannot start another runner');
    }
    const failed = preflight({ dir, config, claude, probe, now }).checks.filter((c) => !c.ok);
    if (failed.length > 0) {
      throw new state.ProtocolError(
        `preflight failed: ${failed.map((c) => `${c.name} (${c.detail})`).join(', ')}`,
      );
    }
    const deps = { dir, env, config, cards, claude, decide, sessionArgs, launch, log, clock };
    const { exitCode } = await runLoop(deps);
    return { output: '', exitCode };
  }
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
    const { output, exitCode } = await execute(process.argv.slice(2));
    if (output) process.stdout.write(`${output}\n`);
    process.exitCode = exitCode;
  } catch (error) {
    process.stderr.write(`error: ${error.message}\n`);
    process.exitCode = 1;
  }
}
