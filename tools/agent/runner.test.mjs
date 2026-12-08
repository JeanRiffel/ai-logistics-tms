import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { execute as agent } from './cli.mjs';
import { execute } from './runner.mjs';
import { healthy } from './testing.mjs';

const T0 = '2026-12-08T10:00:00.000Z';
const minutesLater = (minutes) => new Date(Date.parse(T0) + minutes * 60_000).toISOString();

let dir;
// Inherited GIT_DIR and friends would redirect these commands to another repository.
for (const name of Object.keys(process.env)) {
  if (/^(GIT_|AGENT_)/.test(name)) delete process.env[name];
}
const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe' });
const env = () => ({ AGENT_PROJECT_DIR: dir, CLAUDE_CODE_SESSION_ID: 'session-a' });
const dryRun = (args = [], { now = T0, probe = healthy } = {}) =>
  execute(['--dry-run', ...args], { env: env(), now, probe });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'agent-runner-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'test');
  git('config', 'core.hooksPath', '/dev/null');
  writeFileSync(join(dir, '.gitignore'), '.agent/\nHANDOFF.md\n');
  git('add', '.gitignore');
  git('commit', '-qm', 'init');
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const initRun = () => {
  mkdirSync(join(dir, '.agent'), { recursive: true });
  const input = join(dir, '.agent', 'ready.json');
  const cards = [
    { number: 1, title: 'One', labels: ['green'], sections: ['Objective', 'Acceptance Criteria'] },
  ];
  writeFileSync(input, JSON.stringify({ doneListId: 'done', cards }));
  agent(['init', '--input', input], { env: env(), now: T0 });
};

describe('runner dry run', () => {
  it('stops when there is no run and no card is named, and writes nothing', async () => {
    const { output, exitCode } = await dryRun();
    assert.match(output, /Decision: stop \(no unfinished run/);
    assert.doesNotMatch(output, /Command it would run/);
    assert.equal(exitCode, 0);
    assert.equal(existsSync(join(dir, '.agent')), false);
  });

  it('shows the command of a new run, with limits and permissions', async () => {
    const { output } = await dryRun(['--cards', '64,#72']);
    assert.match(output, /Decision: start \(new run for card\(s\) #64 #72\)/);
    assert.match(output, /-p '\/run-ready-cards 64 72'/);
    assert.match(output, /--permission-mode dontAsk/);
    assert.match(output, /--max-budget-usd 5/);
    assert.match(output, /Bash\(gh pr merge \*\)/);
    assert.doesNotMatch(output, /bypassPermissions/);
  });

  it('refuses a new run on a dirty tree and too many or invalid cards', async () => {
    writeFileSync(join(dir, 'stray.txt'), 'x');
    assert.match((await dryRun(['--cards', '64'])).output, /clean working tree/);
    await assert.rejects(() => dryRun(['--cards', '1,2,3,4']), /at most 3/);
    await assert.rejects(() => dryRun(['--cards', 'abc']), /card numbers/);
  });

  it('waits for another session until its lease expires, without changing the state', async () => {
    initRun();
    const path = join(dir, '.agent', 'run.json');
    const before = readFileSync(path, 'utf8');
    assert.match((await dryRun()).output, /held by session session-a/);
    assert.match(
      (await dryRun([], { now: minutesLater(61) })).output,
      /-p '\/run-ready-cards resume'/,
    );
    assert.match((await dryRun(['--cards', '2'])).output, /unfinished/);
    assert.equal(readFileSync(path, 'utf8'), before);
  });

  it('reports the open question of a run that needs the user', async () => {
    initRun();
    agent(['block', '--card', '1', '--kind', 'decision', '--question', 'Which one?'], {
      env: env(),
      now: T0,
    });
    const { output } = await dryRun();
    assert.match(output, /Decision: stop \(run is waiting_human/);
    assert.match(output, /#1 \(decision\): Which one\?/);
  });

  it('checks logins, the Docker daemon and the Trello connector', async () => {
    const probe = (command, args) => {
      if (args?.[0] === 'auth') return command === 'gh' ? null : '{"loggedIn":false}';
      if (args?.[0] === 'mcp') return 'claude.ai Trello: https://x - ✘ Failed to connect';
      if (args?.[0] === 'info') return null;
      return '1.0.0';
    };
    const { output, exitCode } = await dryRun(['--cards', '64'], { probe });
    for (const line of [
      /FAIL claude login: not logged in/,
      /FAIL gh login: not logged in/,
      /FAIL docker daemon: not reachable/,
      /FAIL Trello connector: not connected/,
    ]) {
      assert.match(output, line);
    }
    assert.equal(exitCode, 1);
  });

  it('registers the guard itself and refuses to start from a runner session', async () => {
    const { output } = await dryRun(['--cards', '64']);
    assert.match(output, /--settings .*PreToolUse.*hook\.mjs/);
    // Another way to run commands, which the guard does not see.
    assert.match(output, /--disallowedTools .* Monitor /);
    await assert.rejects(
      () => execute(['--cards', '64'], { env: { ...env(), AGENT_RUNNER: '1' }, probe: healthy }),
      /cannot start another runner/,
    );
  });

  it('honours the stop file', async () => {
    mkdirSync(join(dir, '.agent'));
    writeFileSync(join(dir, '.agent', 'stop'), '');
    assert.match((await dryRun(['--cards', '64'])).output, /stop file/);
  });

  it('fails the preflight when a tool is missing', async () => {
    const probe = (command, args) => (command === 'pnpm' ? null : healthy(command, args));
    const { output, exitCode } = await dryRun(['--cards', '64'], { probe });
    assert.match(output, /FAIL pnpm: not found/);
    assert.match(output, /would be refused/);
    assert.equal(exitCode, 1);
  });
});
