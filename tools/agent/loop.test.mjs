import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { execute as agent } from './cli.mjs';
import { usage } from './loop.mjs';
import { execute } from './runner.mjs';
import { childEnv, launchSession, parseResult } from './session.mjs';
import { loadConfig, readRun } from './store.mjs';
import { healthy } from './testing.mjs';

const T0 = '2026-12-08T10:00:00.000Z';
const PR = 'https://github.com/owner/repo/pull/7';

let dir;
let logs;
// Inherited GIT_DIR and friends would redirect these commands to another repository.
for (const name of Object.keys(process.env)) {
  if (/^(GIT_|AGENT_)/.test(name)) delete process.env[name];
}
const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe' });
const env = () => ({ AGENT_PROJECT_DIR: dir, PATH: process.env.PATH });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'agent-loop-'));
  logs = [];
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'test');
  git('config', 'core.hooksPath', '/dev/null');
  writeFileSync(join(dir, '.gitignore'), '.agent/\nHANDOFF.md\n');
  git('add', '.gitignore');
  git('commit', '-qm', 'init');
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const argOf = (args, flag) => args[args.indexOf(flag) + 1];
const done = (extra = {}) => ({
  exitCode: 0,
  error: null,
  timedOut: false,
  interrupted: false,
  stdout: '{}',
  result: { type: 'result', subtype: 'success', is_error: false, total_cost_usd: 1, ...extra },
});

/** A fake session: `step` receives a function that runs protocol commands as that session. */
const fakeLaunch = (steps) => {
  const calls = [];
  const launch = async ({ args }) => {
    const sessionId = argOf(args, '--session-id');
    calls.push({ prompt: argOf(args, '-p'), budget: argOf(args, '--max-budget-usd') });
    const step = steps[Math.min(calls.length, steps.length) - 1];
    const cli = (...command) =>
      agent([...command, '--session', sessionId], { env: env(), now: T0 });
    return step(cli) ?? done();
  };
  return { launch, calls };
};

const init = (cli) => {
  const input = join(dir, '.agent', 'ready.json');
  mkdirSync(join(dir, '.agent'), { recursive: true });
  const cards = [
    { number: 1, title: 'One', labels: ['green'], sections: ['Objective', 'Acceptance Criteria'] },
  ];
  writeFileSync(input, JSON.stringify({ doneListId: 'done', cards }));
  cli('init', '--input', input);
};
const finish = (cli) => {
  cli('claim');
  git('switch', '-q', '-c', 'feat/one');
  cli('start', '--card', '1', '--branch', 'feat/one');
  for (const name of loadConfig().card.requiredChecks) {
    cli('check', '--card', '1', '--name', name, '--result', 'pass');
  }
  cli('complete', '--card', '1', '--pr', PR, '--trello-updated');
};

const run = (launch, args = [], runner = {}) => {
  const config = loadConfig();
  Object.assign(config.runner, runner);
  return execute(args, {
    env: env(),
    probe: healthy,
    clock: () => T0,
    log: (line) => logs.push(line),
    launch,
    config,
  });
};
const output = () => logs.join('\n');

describe('runner loop', () => {
  it('starts a run, resumes it in a new session and stops when it finishes', async () => {
    const { launch, calls } = fakeLaunch([init, finish]);
    const { exitCode } = await run(launch, ['--cards', '1']);
    assert.equal(exitCode, 0);
    assert.deepEqual(
      calls.map((c) => c.prompt),
      ['/run-ready-cards 1', '/run-ready-cards resume'],
    );
    assert.equal(readRun(dir).status, 'finished');
    assert.equal(readRun(dir).owner, null);
    assert.deepEqual(usage(dir, readRun(dir)), { sessions: 2, costUsd: 2 });
  });

  it('stops without a retry when the session creates no run', async () => {
    const { launch, calls } = fakeLaunch([() => done({ result: 'card 1 is not in Ready' })]);
    const { exitCode } = await run(launch, ['--cards', '1']);
    assert.equal(exitCode, 1);
    assert.equal(calls.length, 1);
    assert.match(output(), /created no run: card 1 is not in Ready/);
  });

  it('blocks the card after two sessions without progress', async () => {
    const { launch, calls } = fakeLaunch([init, () => done()]);
    const { exitCode } = await run(launch, ['--cards', '1']);
    assert.equal(exitCode, 2);
    assert.equal(calls.length, 3);
    const [card] = readRun(dir).cards;
    assert.equal(card.status, 'blocked');
    assert.equal(card.blockers[0].kind, 'failure');
    assert.equal(readRun(dir).owner, null);
  });

  it('stops on an outside failure and leaves the card queued', async () => {
    const failure = () => done({ is_error: true, result: 'usage limit reached' });
    const { launch, calls } = fakeLaunch([init, failure]);
    const { exitCode } = await run(launch, ['--cards', '1']);
    assert.equal(exitCode, 1);
    assert.equal(calls.length, 2);
    assert.equal(readRun(dir).cards[0].status, 'queued');
  });

  it('keeps the budget of a run across restarts and shrinks the last session', async () => {
    const limits = { maxBudgetUsdPerSession: 5, maxBudgetUsdPerRun: 8 };
    let note = 0;
    const work = (cli) => {
      cli('claim');
      if (readRun(dir).cards[0].status === 'queued') {
        git('switch', '-q', '-c', 'feat/one');
        cli('start', '--card', '1', '--branch', 'feat/one');
      }
      cli('checkpoint', '--card', '1', '--note', `step-${(note += 1)}`);
      return done({ total_cost_usd: 3 });
    };
    const first = fakeLaunch([
      (cli) => {
        init(cli);
        return done({ total_cost_usd: 3 });
      },
      work,
    ]);
    assert.equal((await run(first.launch, ['--cards', '1'], limits)).exitCode, 2);
    assert.deepEqual(
      first.calls.map((c) => c.budget),
      ['5', '5', '2'],
    );
    const again = fakeLaunch([work]);
    assert.equal((await run(again.launch, [], limits)).exitCode, 2);
    assert.equal(again.calls.length, 0);
    assert.match(output(), /budget of US\$ 8 per run reached/);
  });

  const timedOut = () => ({ ...done(), exitCode: null, timedOut: true, result: null });

  it('recovers the lock of a killed session and still accounts for it', async () => {
    const { launch } = fakeLaunch([
      (cli) => {
        init(cli);
        // A process id above the kernel maximum: certainly not running.
        writeFileSync(join(dir, '.agent', 'lock'), '999999999');
        writeFileSync(join(dir, '.agent', 'stop'), '');
        return timedOut();
      },
    ]);
    assert.equal((await run(launch, ['--cards', '1'])).exitCode, 0);
    assert.equal(existsSync(join(dir, '.agent', 'lock')), false);
    assert.equal(readRun(dir).owner, null);
    assert.deepEqual(usage(dir, readRun(dir)), { sessions: 1, costUsd: 5 });
  });

  it('keeps the record of a session whose lease cannot be released', async () => {
    const { launch, calls } = fakeLaunch([
      (cli) => {
        init(cli);
        writeFileSync(join(dir, '.agent', 'lock'), String(process.pid));
        return done({ total_cost_usd: 2 });
      },
    ]);
    assert.equal((await run(launch, ['--cards', '1'])).exitCode, 2);
    assert.equal(calls.length, 1);
    assert.match(output(), /could not release the session lease: run state is locked/);
    assert.equal(readFileSync(join(dir, '.agent', 'lock'), 'utf8'), String(process.pid));
    assert.deepEqual(usage(dir, readRun(dir)), { sessions: 1, costUsd: 2 });
  });

  it('counts a session whose runner died before it ended', async () => {
    const { launch } = fakeLaunch([
      (cli) => {
        init(cli);
        writeFileSync(join(dir, '.agent', 'stop'), '');
      },
    ]);
    await run(launch, ['--cards', '1']);
    const ledger = join(dir, '.agent', 'runner.jsonl');
    const [started] = readFileSync(ledger, 'utf8').split('\n');
    // Died during the first session: only the start record, before the run id was known.
    writeFileSync(ledger, `${started}\n`);
    assert.deepEqual(usage(dir, readRun(dir)), { sessions: 1, costUsd: 5 });
    // Died during a later session.
    const { runId } = readRun(dir);
    appendFileSync(ledger, `${JSON.stringify({ sessionId: 'b', runId, costUsd: 3 })}\n`);
    assert.deepEqual(usage(dir, readRun(dir)), { sessions: 2, costUsd: 8 });
  });

  it('enforces the session limit', async () => {
    const { launch, calls } = fakeLaunch([init, () => done()]);
    const { exitCode } = await run(launch, ['--cards', '1'], { maxSessions: 1 });
    assert.equal(exitCode, 2);
    assert.equal(calls.length, 1);
    assert.match(output(), /limit of 1 sessions/);
  });

  it('honours the stop file created during a session', async () => {
    const { launch, calls } = fakeLaunch([
      (cli) => {
        init(cli);
        writeFileSync(join(dir, '.agent', 'stop'), '');
      },
    ]);
    assert.equal((await run(launch, ['--cards', '1'])).exitCode, 0);
    assert.equal(calls.length, 1);
  });

  it('stops after an interrupted session and reports denied tools', async () => {
    const { launch } = fakeLaunch([
      (cli) => {
        init(cli);
        const denied = { tool_name: 'Bash', tool_input: { command: 'rm -rf x' } };
        return { ...done({ permission_denials: [denied] }), interrupted: true };
      },
    ]);
    assert.equal((await run(launch, ['--cards', '1'])).exitCode, 2);
    assert.match(output(), /denied: Bash rm -rf x/);
    assert.match(output(), /interrupted/);
  });

  it('refuses a second runner and a failed preflight, starting nothing', async () => {
    mkdirSync(join(dir, '.agent'));
    writeFileSync(join(dir, '.agent', 'runner.pid'), String(process.pid));
    const { launch, calls } = fakeLaunch([init]);
    await assert.rejects(() => run(launch, ['--cards', '1']), /another runner is active/);
    await assert.rejects(
      () => execute(['--cards', '1'], { env: env(), probe: () => null, launch }),
      /preflight failed/,
    );
    assert.equal(calls.length, 0);
    assert.equal(readFileSync(join(dir, '.agent', 'runner.pid'), 'utf8'), String(process.pid));
  });
});

describe('session process', () => {
  const script = (body) => {
    const path = join(dir, 'fake-claude');
    writeFileSync(path, `#!/bin/sh\n${body}\n`);
    chmodSync(path, 0o755);
    return path;
  };
  const launch = (command, extra = {}) =>
    launchSession({ command, args: [], dir, env: env(), timeoutMs: 10_000, ...extra });

  it('reads the JSON result and does not wait for processes left behind', async () => {
    const command = script(`sleep 30 &\necho '{"type":"result","total_cost_usd":0.5}'`);
    const outcome = await launch(command);
    assert.equal(outcome.result.total_cost_usd, 0.5);
    assert.equal(outcome.timedOut, false);
  });

  it('stops a session that exceeds its time', async () => {
    const outcome = await launch(script('sleep 30'), { timeoutMs: 100, graceMs: 100 });
    assert.equal(outcome.timedOut, true);
    assert.equal(outcome.result, null);
  });

  const running = (pid) => {
    try {
      return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, 'utf8'));
    } catch {
      return false;
    }
  };
  /** A descendant in its own process group that keeps both output streams open. */
  const escapee = (prefix = '') =>
    `${prefix} setsid sh -c 'echo $$ > pid; exec sleep 30' &\nwhile [ ! -s pid ]; do sleep 0.01; done`;
  const pidOf = () => Number(readFileSync(join(dir, 'pid'), 'utf8'));
  const elapsed = async (command, extra) => {
    const start = Date.now();
    const outcome = await launch(command, extra);
    return { outcome, ms: Date.now() - start };
  };

  it('kills a descendant that left the process group, on timeout', async () => {
    const command = script(`${escapee()}\nsleep 30`);
    const { outcome, ms } = await elapsed(command, { timeoutMs: 500, graceMs: 200 });
    assert.equal(outcome.timedOut, true);
    assert.ok(ms < 5000, `took ${ms} ms`);
    assert.equal(running(pidOf()), false);
  });

  it('kills such a descendant when the session ends normally', async () => {
    const command = script(`${escapee()}\necho '{"type":"result","subtype":"s"}'`);
    const { outcome, ms } = await elapsed(command);
    assert.equal(outcome.result.subtype, 's');
    assert.ok(ms < 5000, `took ${ms} ms`);
    assert.equal(running(pidOf()), false);
  });

  it('does not wait for a process that cannot be traced to the session', async () => {
    // An emptied environment loses the tag: it survives, but must not hold the runner.
    const command = script(`${escapee('env -i PATH="$PATH"')}\necho done`);
    const { outcome, ms } = await elapsed(command, { drainMs: 300 });
    const pid = pidOf();
    process.kill(pid, 'SIGKILL');
    assert.equal(outcome.stdout, 'done\n');
    assert.ok(ms < 5000, `took ${ms} ms`);
  });

  it('reports an executable that cannot start', async () => {
    assert.match((await launch(join(dir, 'missing'))).error, /ENOENT/);
  });

  it('does not pass the parent session to the child, and parses both output shapes', () => {
    const parent = { CLAUDE_CODE_SESSION_ID: 'x', CLAUDE_CODE_OAUTH_TOKEN: 't' };
    assert.deepEqual(childEnv(parent, '/d', { cards: [64, 72], tag: 'g' }), {
      CLAUDE_CODE_OAUTH_TOKEN: 't',
      AGENT_PROJECT_DIR: '/d',
      AGENT_RUNNER: '1',
      AGENT_RUNNER_CARDS: '64,72',
      AGENT_RUNNER_TAG: 'g',
    });
    assert.equal(parseResult('[{"type":"system"},{"type":"result","subtype":"s"}]').subtype, 's');
    assert.equal(parseResult('not json'), null);
  });
});
