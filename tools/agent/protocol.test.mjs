import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { execute } from './cli.mjs';
import { forbiddenReason, handle } from './hook.mjs';
import { selectCards } from './state.mjs';
import { loadConfig, readRun } from './store.mjs';

const config = loadConfig();
const SECTIONS = ['Context', 'Objective', 'Acceptance Criteria'];
const card = (number, extra = {}) => ({
  number,
  title: `Card ${number}`,
  url: `https://trello.com/c/x${number}`,
  labels: ['green'],
  sections: SECTIONS,
  ...extra,
});
const PR = 'https://github.com/owner/repo/pull/7';
const T0 = '2026-12-07T10:00:00.000Z';
const minutesLater = (minutes) => new Date(Date.parse(T0) + minutes * 60_000).toISOString();

let dir;
let input;
// Inherited GIT_DIR and friends would redirect these commands to another repository.
for (const name of Object.keys(process.env)) {
  if (/^(GIT_|AGENT_)/.test(name)) delete process.env[name];
}
const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe' });
const env = (session = 'session-a') => ({
  AGENT_PROJECT_DIR: dir,
  CLAUDE_CODE_SESSION_ID: session,
});
const agent = (args, { session, now = T0 } = {}) =>
  execute(args.split(' '), { env: env(session), now });
const hook = (event, extra = {}, now = T0) =>
  handle(
    { hook_event_name: event, session_id: 'session-a', ...extra },
    { env: { AGENT_PROJECT_DIR: dir }, now },
  );

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'agent-protocol-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'test');
  git('config', 'core.hooksPath', '/dev/null');
  writeFileSync(join(dir, '.gitignore'), '.agent/\nHANDOFF.md\n');
  git('add', '.gitignore');
  git('commit', '-qm', 'init');
  input = join(mkdtempSync(join(tmpdir(), 'agent-input-')), 'ready.json');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(join(input, '..'), { recursive: true, force: true });
});

const init = (cards = [card(1), card(2)], args = '') => {
  writeFileSync(input, JSON.stringify({ doneListId: 'ari:list/done-1', cards }));
  return agent(`init --input ${input}${args}`);
};
const startOn = (number, branch = `feat/card-${number}`) => {
  git('switch', '-q', '-c', branch);
  agent(`start --card ${number} --branch ${branch}`);
};
const passAll = (number) => {
  for (const name of config.card.requiredChecks) {
    agent(`check --card ${number} --name ${name} --result pass`);
  }
};

describe('selection', () => {
  it('selects only labelled or named cards that are ready, in list order', () => {
    const cards = [
      card(1, { labels: [] }),
      card(2, { sections: ['Context'] }),
      card(3, { labels: ['red', 'green'] }),
      card(4),
      card(5),
    ];
    const { selected, skipped } = selectCards(cards, { config, max: 2 });
    assert.deepEqual(
      selected.map((c) => c.number),
      [3, 4],
    );
    assert.match(skipped.find((s) => s.number === 1).reason, /not authorized/);
    assert.match(skipped.find((s) => s.number === 2).reason, /Objective, Acceptance Criteria/);
    assert.match(skipped.find((s) => s.number === 5).reason, /limit of 2/);
  });

  it('authorizes a named card without the label and reports names that are not in Ready', () => {
    const { selected, skipped } = selectCards([card(1, { labels: [] }), card(2)], {
      config,
      only: [1, 99],
    });
    assert.deepEqual(
      selected.map((c) => c.number),
      [1],
    );
    assert.equal(skipped.find((s) => s.number === 99).reason, 'not in the Ready list');
  });

  it('refuses to create a run with nothing authorized', () => {
    assert.throws(() => init([]), /Ready list is empty/);
    assert.throws(() => init([card(1, { labels: [] })]), /no authorized card/);
    assert.equal(readRun(dir), null);
  });
});

describe('execution', () => {
  it('runs cards one at a time and finishes only with evidence', () => {
    init();
    assert.throws(() => agent('start --card 1 --branch main'), /needs its own branch/);
    assert.throws(() => agent('start --card 1 --branch feat/other'), /current branch/);
    git('switch', '-q', '-c', 'feat/card-2');
    assert.throws(() => agent('start --card 2 --branch feat/card-2'), /#1 comes first/);
    git('switch', '-q', 'main');
    startOn(1);
    assert.throws(() => agent('start --card 2 --branch feat/card-1'), /one at a time/);
    assert.throws(() => agent(`complete --card 1 --pr ${PR} --trello-updated`), /lint, typecheck/);
    passAll(1);
    assert.throws(() => agent(`complete --card 1 --pr ${PR}`), /move the card to Review/);
    const next = JSON.parse(agent(`complete --card 1 --pr ${PR} --trello-updated`));
    assert.deepEqual([next.action, next.card], ['continue', 2]);

    git('switch', '-q', 'main');
    startOn(2, 'feat/second');
    passAll(2);
    const end = JSON.parse(agent(`complete --card 2 --pr ${PR} --trello-updated`));
    assert.equal(end.action, 'finished');
    assert.throws(() => agent('resume'), /finished/);
  });

  it('drops earlier evidence when the code changes again', () => {
    init();
    startOn(1);
    passAll(1);
    agent('checkpoint --card 1 --step implemented');
    assert.deepEqual(readRun(dir).cards[0].checks, {});
  });

  it('requires a clean tree to complete or block started work', () => {
    init();
    startOn(1);
    writeFileSync(join(dir, 'new-file.ts'), 'x');
    assert.throws(() => agent('block --card 1 --kind decision --question Which?'), /not clean/);
    assert.throws(() => agent(`complete --card 1 --pr ${PR} --trello-updated`), /not clean/);
  });

  it('ignores the configured generated file', () => {
    init();
    execFileSync('mkdir', ['-p', join(dir, 'apps/web')]);
    writeFileSync(join(dir, 'apps/web/AGENTS.md'), 'generated');
    startOn(1);
    assert.equal(readRun(dir).cards[0].status, 'in_progress');
  });
});

describe('blockers', () => {
  it('moves on, then waits for the user, and requeues the answered card', () => {
    init();
    let next = JSON.parse(agent('block --card 1 --kind decision --question Which?'));
    assert.deepEqual([next.action, next.card], ['continue', 2]);
    next = JSON.parse(agent('block --card 2 --kind external --question Access?'));
    assert.equal(next.action, 'waiting_human');
    assert.deepEqual(
      next.questions.map((q) => q.card),
      [1, 2],
    );

    next = JSON.parse(agent('answer --card 1 --answer A'));
    assert.deepEqual([next.action, next.card], ['continue', 1]);
    assert.equal(readRun(dir).cards[0].blockers[0].answer, 'A');
  });

  it('stops after consecutive failures', () => {
    init([card(1), card(2), card(3)]);
    agent('block --card 1 --kind failure --question Tests');
    const next = JSON.parse(agent('block --card 2 --kind failure --question Tests'));
    assert.equal(next.action, 'waiting_human');
    assert.match(next.reason, /2 consecutive failures/);
  });

  it('refuses a second run while one is unfinished', () => {
    init();
    assert.throws(() => init(), /still active/);
    agent('abort --reason done');
    init([card(5)]);
    assert.equal(readRun(dir).cards[0].number, 5);
  });
});

describe('ownership', () => {
  it('keeps a second session out while the lease is fresh', () => {
    init();
    const other = { session: 'session-b', now: minutesLater(5) };
    assert.throws(() => agent('claim', other), /held by session session-a/);
    assert.throws(() => agent('pause --reason x', other), /does not own/);
    agent('claim', { ...other, now: minutesLater(config.run.leaseMinutes + 1) });
    assert.equal(readRun(dir).owner.sessionId, 'session-b');
  });

  it('lets a new session take over after the previous one ended', () => {
    init();
    startOn(1);
    agent('checkpoint --card 1 --step committed --next push');
    hook('SessionEnd', { reason: 'other' });
    assert.equal(readRun(dir).owner, null);
    const next = JSON.parse(agent('claim', { session: 'session-b', now: minutesLater(1) }));
    assert.deepEqual([next.card, next.step, next.nextAction], [1, 'committed', 'push']);
  });
});

describe('handoff document', () => {
  it('writes the generated block and preserves the narrative', () => {
    writeFileSync(join(dir, 'HANDOFF.md'), '# Session Handoff\n\n## 1. Metadata\n\nkeep me\n');
    init();
    agent('block --card 1 --kind decision --question Which? --option A --option B');
    agent('handoff');
    const text = readFileSync(join(dir, 'HANDOFF.md'), 'utf8');
    assert.equal(text.match(/## Execution run \(generated\)/g).length, 1);
    assert.match(text, /keep me/);
    assert.match(text, /#1 \(decision\): Which\? Options: A \/ B/);
  });
});

describe('local file safety', () => {
  it('rejects a state file whose run id could leave .agent/', () => {
    init();
    const path = join(dir, '.agent', 'run.json');
    writeFileSync(path, readFileSync(path, 'utf8').replace(/run-\d{14}/, '../../escape'));
    assert.throws(() => agent('status'), /unexpected run id/);
  });

  it('does not write through a symbolic link', () => {
    const target = join(input, '..', 'outside.md');
    writeFileSync(target, 'untouched');
    symlinkSync(target, join(dir, 'HANDOFF.md'));
    assert.throws(() => init(), /symbolic link/);
    assert.equal(readFileSync(target, 'utf8'), 'untouched');
  });
});

describe('hooks', () => {
  it('stays silent without a run or handoff', () => {
    assert.equal(hook('SessionStart', { source: 'startup' }), null);
    assert.equal(hook('Stop'), null);
    assert.equal(hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'ls' } }), null);
    assert.equal(hook('PreCompact'), null);
    assert.equal(hook('SessionEnd'), null);
    // A clone that never starts a run gets no files written by the hooks.
    assert.equal(existsSync(join(dir, '.agent')), false);
    assert.equal(existsSync(join(dir, 'HANDOFF.md')), false);
  });

  it('tells a new session about the run without handing it over', () => {
    init();
    const out = hook('SessionStart', { source: 'startup', session_id: 'session-b' });
    const text = out.hookSpecificOutput.additionalContext;
    assert.match(text, /does NOT own/);
    assert.match(text, /Do not work on it unless the user asks/);
    assert.ok(text.length < 10_000);
  });

  it('tells the owning session to continue after compaction', () => {
    init();
    assert.match(hook('PreCompact', { trigger: 'auto' }), /Keep in the summary/);
    const out = hook('SessionStart', { source: 'compact' });
    assert.match(out.hookSpecificOutput.additionalContext, /continue where it stopped/);
  });

  it('nudges the owner once when it stops with work left', () => {
    init();
    assert.equal(hook('Stop', { stop_hook_active: false }).decision, 'block');
    assert.equal(hook('Stop', { stop_hook_active: true }), null);
    assert.equal(hook('Stop', { session_id: 'session-b' }), null);
    agent('pause --reason user');
    assert.equal(hook('Stop'), null);
  });

  it('denies actions reserved to the user while the run is active', () => {
    init();
    const call = (command) =>
      hook('PreToolUse', { tool_name: 'Bash', tool_input: { command } })?.hookSpecificOutput
        .permissionDecision;
    for (const command of [
      'gh pr merge 7 --squash',
      'git push --force origin feat/x',
      'git push -f',
      'git push origin main',
      'git push origin HEAD:main',
      'git commit --no-verify -m x',
      'git commit -nm x',
      'git -c core.hooksPath=/dev/null commit -m x',
      'git -C . push -f',
      'git push -fu origin feat/x',
      'git push origin +feat/x',
      'git push --force-with-lease=feat/x origin',
      'git push --mirror',
      'git push origin --delete feat/x',
      'git push origin :feat/x',
      'git push origin "main"',
      'git push origin refs/heads/main',
      'gh -R owner/repo pr merge 7',
      'gh api -X PUT repos/o/r/pulls/7/merge',
    ]) {
      assert.equal(call(command), 'deny', command);
    }
    for (const command of [
      'git push -u origin feat/x',
      'git push origin fix/main-menu',
      'git switch main && git pull --ff-only',
      'gh pr create --base main',
      'git commit -m "feat: add x"',
      'git push origin feat/x && rm -f note.txt',
      'git stash push -m wip',
    ]) {
      assert.equal(call(command), undefined, command);
    }
    agent('pause --reason user');
    assert.equal(call('gh pr merge 7'), undefined);
  });

  it('keeps cards out of Done', () => {
    const run = { trello: { doneListId: 'ari:list/done-1' } };
    const tool = 'mcp__claude_ai_Trello__trelloWriteCard';
    assert.ok(forbiddenReason(tool, { action: 'move', listId: 'ari:list/done-1' }, run));
    assert.ok(forbiddenReason(tool, { action: 'archive' }, run));
    assert.equal(forbiddenReason(tool, { action: 'move', listId: 'ari:list/review' }, run), null);
    assert.equal(forbiddenReason(tool, { action: 'add_comment' }, run), null);
  });

  it('works as a process and never fails the session', () => {
    init();
    const script = fileURLToPath(new URL('./hook.mjs', import.meta.url));
    const run = (stdin) =>
      spawnSync(process.execPath, [script], {
        input: stdin,
        encoding: 'utf8',
        env: { ...process.env, AGENT_PROJECT_DIR: dir },
      });
    const ok = run(JSON.stringify({ hook_event_name: 'SessionStart', session_id: 'session-a' }));
    assert.equal(ok.status, 0);
    assert.equal(JSON.parse(ok.stdout).hookSpecificOutput.hookEventName, 'SessionStart');
    const broken = run('not json');
    assert.equal(broken.status, 0);
    assert.match(broken.stderr, /hook failed/);
  });
});
