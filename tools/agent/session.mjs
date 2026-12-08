// Runs one headless Claude Code session and reads its result. No protocol rules here.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';

import { RUNNER_MARK } from './policy.mjs';

// Left over when the runner is started from inside Claude Code; the child must not inherit them.
// Authentication variables are kept.
const INHERITED = [
  'AGENT_SESSION_ID',
  'CLAUDECODE',
  'CLAUDE_CODE_CHILD_NOTES_DIR',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_SSE_PORT',
  'CLAUDE_EFFORT',
  'CLAUDE_PID',
  'CLAUDE_PROJECT_DIR',
];
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
const TAG = 'AGENT_RUNNER_TAG';

export const childEnv = (env, dir, { cards = [], tag = randomUUID() } = {}) => ({
  ...Object.fromEntries(Object.entries(env).filter(([name]) => !INHERITED.includes(name))),
  AGENT_PROJECT_DIR: dir,
  [RUNNER_MARK]: '1',
  AGENT_RUNNER_CARDS: cards.join(','),
  [TAG]: tag,
});

/** Reads the `--output-format json` result; null if the session left none. */
export function parseResult(stdout) {
  try {
    const parsed = JSON.parse(stdout);
    const result = Array.isArray(parsed) ? parsed.findLast((m) => m.type === 'result') : parsed;
    return result?.type === 'result' ? result : null;
  } catch {
    return null;
  }
}

/** Processes that inherited the tag of a session, in any process group (Linux only). */
function tagged(tag) {
  let entries;
  try {
    entries = readdirSync('/proc');
  } catch {
    return [];
  }
  return entries.filter((pid) => {
    if (!/^\d+$/.test(pid)) return false;
    try {
      return readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`${TAG}=${tag}`);
    } catch {
      return false; // Gone, or another user's.
    }
  });
}

const send = (pid, signal) => {
  try {
    process.kill(pid, signal);
  } catch {
    // Already gone.
  }
};

/**
 * Starts the session in its own process group. A timeout or a signal to the runner reaches that
 * group and every process carrying the session's tag, and the result never waits longer than
 * `drainMs` after the session itself ended.
 */
export function launchSession({
  command,
  args,
  dir,
  env,
  cards,
  timeoutMs,
  graceMs = 30_000,
  drainMs = 5_000,
}) {
  return new Promise((resolve) => {
    const tag = randomUUID();
    const child = spawn(command, args, {
      cwd: dir,
      env: childEnv(env, dir, { cards, tag }),
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const chunks = [];
    let timedOut = false;
    let interrupted = false;
    let killTimer = null;
    let drainTimer = null;
    let settled = false;

    const signalAll = (signal) => {
      if (child.pid) send(-child.pid, signal);
      for (const pid of tagged(tag)) send(Number(pid), signal);
    };
    const stop = () => {
      signalAll('SIGINT');
      killTimer ??= setTimeout(() => signalAll('SIGKILL'), graceMs);
    };
    const onSignal = () => {
      interrupted = true;
      stop();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs);
    for (const signal of SIGNALS) process.on(signal, onSignal);

    const finish = (exitCode, error = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(killTimer);
      clearTimeout(drainTimer);
      for (const signal of SIGNALS) process.off(signal, onSignal);
      // A process that escaped the kill must not keep the streams, and the runner, open.
      child.stdout.destroy();
      child.stderr.destroy();
      const stdout = Buffer.concat(chunks).toString('utf8');
      resolve({ exitCode, error, timedOut, interrupted, stdout, result: parseResult(stdout) });
    };

    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => process.stderr.write(chunk));
    child.on('error', (error) => finish(null, error.message));
    // Nothing the session started may outlive it.
    child.on('exit', (code) => {
      signalAll('SIGKILL');
      drainTimer = setTimeout(() => finish(code), drainMs);
    });
    child.on('close', (code) => finish(code));
  });
}
