import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { execute } from './cli.mjs';
import { handle } from './hook.mjs';
import { loadConfig, readRun, withLock } from './store.mjs';

const config = loadConfig();
const T0 = '2026-12-08T10:00:00.000Z';
const TRELLO = 'mcp__claude_ai_Trello__trelloWriteCard';
const DONE = 'ari:cloud:trello::list/workspace/w/done-list';

let dir;
// Inherited GIT_DIR and friends would redirect these commands to another repository.
for (const name of Object.keys(process.env)) {
  if (/^(GIT_|AGENT_)/.test(name)) delete process.env[name];
}
const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe' });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'agent-guard-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'test');
  git('config', 'core.hooksPath', '/dev/null');
  writeFileSync(join(dir, '.gitignore'), '.agent/\nHANDOFF.md\n');
  git('add', '.gitignore');
  git('commit', '-qm', 'init');
  mkdirSync(join(dir, '.agent'));
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const runnerEnv = (cards = '1') => ({
  AGENT_PROJECT_DIR: dir,
  AGENT_RUNNER: '1',
  AGENT_RUNNER_CARDS: cards,
});
const agent = (args, env = { AGENT_PROJECT_DIR: dir }) =>
  execute(args, { env: { CLAUDE_CODE_SESSION_ID: 's', ...env }, now: T0 });
const decision = (tool_name, tool_input, env = runnerEnv()) =>
  handle({ hook_event_name: 'PreToolUse', session_id: 's', tool_name, tool_input }, { env })
    ?.hookSpecificOutput.permissionDecision;
const bash = (command) => decision('Bash', { command });
const writeInput = () => {
  const input = join(dir, '.agent', 'ready.json');
  const cards = [1, 2].map((number) => ({
    number,
    title: `Card ${number}`,
    labels: ['green'],
    sections: ['Objective', 'Acceptance Criteria'],
  }));
  writeFileSync(input, JSON.stringify({ doneListId: DONE, cards }));
  return input;
};

const FORBIDDEN = [
  'git push -u origin feat/x --force',
  'git push -u origin feat/x -f',
  'git push --force-with-lease -u origin feat/x',
  'git push -u origin +feat/x',
  'git push -u origin feat/x:main',
  'git push -u origin main',
  'git push -u origin heads/main',
  'git push -u origin HEAD',
  'git push',
  'git push origin --delete feat/x',
  'git push -u origin feat/x "--force"',
  "git push -u origin feat/x --for''ce",
  'git push -u origin feat/x {--force,}',
  'git push -u origin feat/x $FLAG',
  'git -C . push -u origin feat/x',
  'git -c core.hooksPath=/dev/null commit -m x',
  'git commit --no-verify -m x',
  'git commit --no-verif -m x',
  'git commit -nm x',
  'git commit --amend -m x',
  'git commit -m "$(rm -rf .)"',
  'git config core.hooksPath /dev/null',
  'git reset --hard',
  'git switch -f main',
  'git switch -C main',
  'git branch -D feat/x',
  'git add -f HANDOFF.md',
  'git add .',
  'git fetch origin main:main',
  'git diff --output=.claude/settings.json',
  'git status; git push -f',
  'git status && gh pr merge 7',
  'git status\ngit push -f',
  'gh pr merge 7 --squash',
  'gh -R o/r pr merge 7',
  'gh api -X PUT repos/o/r/pulls/7/merge',
  'gh pr close 7',
  'gh pr create -R other/repo',
  'pnpm exec git push -f',
  'pnpm dlx thing',
  'pnpm add left-pad',
  'pnpm db:migrate',
  'pnpm test -- --reporter=x',
  'env -u AGENT_RUNNER node tools/agent/cli.mjs resume',
  'AGENT_RUNNER= node tools/agent/cli.mjs resume',
  'bash -c "git push -f"',
  'node -e "process.exit()"',
  'node tools/agent/runner.mjs',
  'node tools/agent/cli.mjs answer --card 1 --answer yes',
  'node tools/agent/cli.mjs resume',
  'node tools/agent/cli.mjs abort --reason x',
  'node tools/agent/cli.mjs claim --force',
  'node tools/agent/cli.mjs claim --session other',
  'docker run -d --rm --name tms-e2e-pg -v /:/host postgres:17-alpine',
  'docker run -d --rm --name tms-e2e-pg --privileged postgres:17-alpine',
  'docker stop other-container',
  'echo x > .claude/settings.json',
  'cat < /etc/passwd',
  'rm -rf .',
  'cd /tmp && git status',
];

const ALLOWED = [
  'git status',
  'git switch main && git pull --ff-only',
  'git switch -c feat/web-metrics',
  'git log main..feat/x --oneline',
  'git add apps/web/src/app/page.tsx "apps/web/src/app/orders/[id]/page.tsx"',
  'git commit -m "feat(web): add metrics" -m "Co-Authored-By: Claude <noreply@anthropic.com>"',
  "git commit -m 'docs: mention `pnpm test` and $HOME'",
  'git push -u origin feat/web-metrics',
  'gh pr create --base main --title "feat: x" --body "Card: https://trello.com/c/x"',
  'gh pr checks 7 --watch',
  'pnpm lint 2>&1 | tail -20',
  'pnpm test > /dev/null',
  'pnpm --filter @tms/web test src/features/orders',
  'pnpm install --frozen-lockfile',
  'node tools/agent/cli.mjs claim',
  'node tools/agent/cli.mjs block --card 1 --kind external --question "Need --force?"',
  'docker run -d --rm --name tms-e2e-pg -e POSTGRES_USER=test -p 127.0.0.1:55432:5432 postgres:17-alpine',
  "docker exec tms-e2e-pg sh -c 'until pg_isready -U test; do sleep 1; done'",
  'docker stop tms-e2e-pg',
];

const assertGuarded = () => {
  for (const command of FORBIDDEN) assert.equal(bash(command), 'deny', command);
  for (const command of ALLOWED) assert.equal(bash(command), undefined, command);
  const move = (listId, extra) => decision(TRELLO, { action: 'move', listId, ...extra });
  for (const listId of [DONE, 'ari:list/backlog']) assert.equal(move(listId), 'deny', listId);
  for (const listId of Object.values(config.trello.listIds)) {
    assert.equal(move(listId), undefined, listId);
    assert.equal(move(listId, { boardId: 'ari:board/other' }), 'deny');
  }
  for (const action of ['archive', 'mark_done', 'update', 'create', 'update_comment']) {
    assert.equal(decision(TRELLO, { action }), 'deny', action);
  }
  assert.equal(decision(TRELLO, { action: 'add_comment' }), undefined);
  assert.equal(decision('mcp__claude_ai_Trello__trelloReadCard', { action: 'get' }), undefined);
  assert.equal(decision('mcp__claude_ai_Trello__trelloWriteList', {}), 'deny');
  assert.equal(decision('mcp__other__anything', {}), 'deny');
};

describe('runner session guard', () => {
  const init = () => agent(['init', '--input', writeInput()]);
  const states = {
    'without a run': () => {},
    active: init,
    paused: () => {
      init();
      agent(['pause', '--reason', 'x']);
    },
    aborted: () => {
      init();
      agent(['abort', '--reason', 'x']);
    },
    waiting_human: () => {
      init();
      for (const card of ['1', '2']) {
        agent(['block', '--card', card, '--kind', 'external', '--question', 'q']);
      }
    },
    finished: () => {
      init();
      for (const number of [1, 2]) {
        git('switch', '-q', '-c', `feat/card-${number}`);
        agent(['start', '--card', `${number}`, '--branch', `feat/card-${number}`]);
        for (const name of config.card.requiredChecks) {
          agent(['check', '--card', `${number}`, '--name', name, '--result', 'pass']);
        }
        const pr = 'https://github.com/o/r/pull/1';
        agent(['complete', '--card', `${number}`, '--pr', pr, '--trello-updated']);
      }
    },
  };

  for (const [status, arrange] of Object.entries(states)) {
    it(`applies with the run ${status}`, () => {
      arrange();
      if (status !== 'without a run') assert.equal(readRun(dir).status, status);
      assertGuarded();
    });
  }

  it('applies to a session that does not own the run, even with a broken state file', () => {
    writeFileSync(join(dir, '.agent', 'run.json'), 'not json');
    assert.equal(bash('git push -f'), 'deny');
  });

  it('keeps writes inside the project and away from protected files', () => {
    const write = (file_path) => decision('Write', { file_path });
    symlinkSync(tmpdir(), join(dir, 'outside'));
    symlinkSync(join(tmpdir(), 'nowhere-at-all'), join(dir, 'dangling'));
    for (const path of [
      '/etc/hosts',
      join(dir, '..', 'other-repo', 'file'),
      '.git/config',
      '.claude/settings.json',
      '.githooks/pre-push',
      'tools/agent/policy.mjs',
      '.agent/run.json',
      '.agent/lock',
      '.env',
      'apps/api/.env.local',
      'outside/file',
    ]) {
      assert.equal(write(path), 'deny', path);
    }
    assert.throws(() => write('dangling'), /cannot resolve/);
    for (const path of [
      'apps/web/src/new/file.ts',
      join(dir, 'HANDOFF.md'),
      '.agent/ready.json',
      '.env.example',
    ]) {
      assert.equal(write(path), undefined, path);
    }
  });

  it('leaves interactive sessions as they were', () => {
    assert.equal(
      decision('Bash', { command: 'rm -rf build' }, { AGENT_PROJECT_DIR: dir }),
      undefined,
    );
  });

  it('fails closed as a process when the guard cannot decide', () => {
    const script = fileURLToPath(new URL('./hook.mjs', import.meta.url));
    const call = (input) => {
      const out = spawnSync(process.execPath, [script], {
        input,
        encoding: 'utf8',
        env: { ...process.env, ...runnerEnv() },
      });
      assert.equal(out.status, 0);
      return JSON.parse(out.stdout).hookSpecificOutput.permissionDecision;
    };
    assert.equal(call('not json'), 'deny');
    symlinkSync(join(tmpdir(), 'nowhere-at-all'), join(dir, 'dangling'));
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Write' };
    assert.equal(call(JSON.stringify({ ...event, tool_input: { file_path: 'dangling' } })), 'deny');
  });
});

describe('state tool in a runner session', () => {
  const refused = (args, env = runnerEnv()) =>
    assert.throws(() => agent(args, env), /runner session/, args.join(' '));

  it('refuses what only the user may decide', () => {
    for (const args of [
      ['answer', '--card', '1', '--answer', 'yes'],
      ['resume'],
      ['abort', '--reason', 'x'],
      ['claim', '--force'],
      ['claim', '--session', 'other'],
    ]) {
      refused(args);
    }
  });

  it('creates a run only for the cards given to the runner', () => {
    const input = writeInput();
    const init = ['init', '--input', input];
    refused(init);
    refused([...init, '--only', '2']);
    refused([...init, '--only', '1,2']);
    refused([...init, '--only', '1', '--max', '9']);
    refused([...init, '--only', '1'], runnerEnv(''));
    agent([...init, '--only', '1'], runnerEnv());
    assert.deepEqual(
      readRun(dir).cards.map((c) => c.number),
      [1],
    );
  });
});

describe('state lock', () => {
  const lock = () => join(dir, '.agent', 'lock');
  const DEAD = '999999999';
  const old = (path) => utimesSync(path, new Date(0), new Date(0));
  const take = () => withLock(dir, () => readFileSync(lock(), 'utf8'));

  it('names its process while held and is removed afterwards', () => {
    assert.equal(take(), String(process.pid));
    assert.equal(existsSync(lock()), false);
  });

  it('is taken over from a process that is gone, however recent', () => {
    writeFileSync(lock(), DEAD);
    assert.equal(take(), String(process.pid));
  });

  it('is never taken from a running process, however old', () => {
    writeFileSync(lock(), String(process.ppid));
    old(lock());
    assert.throws(take, /locked by another process/);
    assert.equal(readFileSync(lock(), 'utf8'), String(process.ppid));
  });

  it('takes over a lock of the earlier format only once it is old', () => {
    mkdirSync(lock());
    assert.throws(take, /locked/);
    old(lock());
    assert.equal(take(), String(process.pid));
  });

  it('refuses while another process is recovering, and clears an abandoned recovery', () => {
    writeFileSync(lock(), DEAD);
    const guard = `${lock()}.recover`;
    mkdirSync(guard);
    assert.throws(take, /locked/);
    assert.equal(readFileSync(lock(), 'utf8'), DEAD);
    old(guard);
    assert.throws(take, /locked/);
    assert.equal(take(), String(process.pid));
  });
});
