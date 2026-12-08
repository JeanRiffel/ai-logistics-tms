// The execution loop of the runner: starts sessions until the run is finished, needs a person or
// reaches a limit. It decides nothing about the work itself.
// See docs/engineering/autonomous-execution-runner-proposal.md.
import { randomUUID } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { execute as agent } from './cli.mjs';
import * as state from './state.mjs';
import * as store from './store.mjs';

export const EXIT = { done: 0, failed: 1, needsUser: 2 };

const MAX_SESSIONS_WITHOUT_PROGRESS = 2;

const ledgerPath = (dir) => join(dir, '.agent', 'runner.jsonl');

const record = (dir, entry) => appendFileSync(ledgerPath(dir), `${JSON.stringify(entry)}\n`);

/**
 * What earlier runner sessions of this run used, so that restarting does not reset the limits. A
 * session is recorded when it starts, with its whole budget, and again when it ends: if the runner
 * dies in between, the first record stands.
 */
export function usage(dir, run) {
  const lines = existsSync(ledgerPath(dir))
    ? readFileSync(ledgerPath(dir), 'utf8').split('\n').filter(Boolean)
    : [];
  const sessions = [
    ...new Map(lines.map((line) => JSON.parse(line)).map((e) => [e.sessionId, e])).values(),
  ];
  const mine = sessions.filter((e) => e.runId === run.runId);
  // The session that created this run, if the runner died before recording which run that was.
  const orphan = mine.some((e) => e.created)
    ? undefined
    : sessions.findLast((e) => e.runId === null && e.state === 'started' && e.at <= run.createdAt);
  const counted = orphan ? [...mine, orphan] : mine;
  return {
    sessions: counted.length,
    costUsd: counted.reduce((total, entry) => total + entry.costUsd, 0),
  };
}

/** One runner per working copy. A file left by a dead runner is taken over. */
function acquire(dir) {
  mkdirSync(join(dir, '.agent'), { recursive: true });
  const path = join(dir, '.agent', 'runner.pid');
  try {
    writeFileSync(path, String(process.pid), { flag: 'wx' });
  } catch {
    const pid = Number(readFileSync(path, 'utf8'));
    if (Number.isInteger(pid) && pid > 0 && store.processAlive(pid)) {
      throw new state.ProtocolError(`another runner is active (process ${pid})`);
    }
    writeFileSync(path, String(process.pid));
  }
  return () => rmSync(path, { force: true });
}

/** The runner knows its child is dead, so it may release that session's lease, and only that one. */
function release(dir, sessionId, config, now) {
  store.withLock(dir, () => {
    const run = store.readRun(dir);
    if (run?.owner?.sessionId !== sessionId) return;
    run.owner = null;
    run.updatedAt = now;
    run.git = store.gitSnapshot(dir, config, now);
    store.writeRun(dir, run, { command: 'runner:release', sessionId });
    store.writeHandoffBlock(dir, run);
  });
}

const progressOf = (run) =>
  JSON.stringify(
    run && [
      run.runId,
      run.status,
      run.cards.map((c) => [
        c.status,
        c.step,
        c.branch,
        c.prUrl,
        c.note,
        c.nextAction,
        Object.entries(c.checks).map(([name, check]) => [name, check.result]),
        c.blockers.length,
      ]),
    ],
  );

/** Records on the run that its current card is stuck; pauses it if the card cannot be blocked. */
function giveUp(dir, env, now) {
  const sessionId = `runner-${randomUUID()}`;
  const run = store.readRun(dir);
  const { card } = state.nextAction(run);
  const call = (...args) => agent([...args, '--session', sessionId], { env, now });
  const question =
    `${MAX_SESSIONS_WITHOUT_PROGRESS} runner sessions in a row made no progress. ` +
    'Check .agent/sessions/, fix the cause and answer to retry.';
  call('claim');
  let outcome;
  try {
    call('block', '--card', String(card), '--kind', 'failure', '--question', question);
    outcome = `card #${card} blocked: no progress. The runner did not comment on the Trello card`;
  } catch (error) {
    call('pause', '--reason', `no progress on card #${card}`);
    outcome = `run paused: no progress on card #${card}, and it could not be blocked (${error.message})`;
  }
  release(dir, sessionId, store.loadConfig(), now);
  return outcome;
}

const describeDenials = (result) =>
  (result?.permission_denials ?? []).map((d) =>
    `  denied: ${d.tool_name} ${d.tool_input?.command ?? ''}`.trimEnd(),
  );

export async function runLoop({
  dir,
  env,
  config,
  cards,
  claude,
  decide,
  sessionArgs,
  launch,
  log,
  clock = () => new Date().toISOString(),
}) {
  const { runner } = config;
  const unlock = acquire(dir);
  const end = (exitCode, reason) => {
    log(`Runner stopped: ${reason}`);
    return { exitCode, reason };
  };
  try {
    let pending = cards;
    let sessions = 0;
    let stalled = 0;
    for (;;) {
      const now = clock();
      const run = store.readRun(dir);
      if (sessions > 0 && run && !state.isUnfinished(run)) {
        return end(EXIT.done, `run ${run.runId} ${run.status}\n${store.renderRun(run)}`);
      }
      const git = store.gitSnapshot(dir, config, now);
      const decision = decide({ dir, run, git, cards: pending, config, now });
      if (decision.action === 'stop') {
        const questions = (decision.questions ?? []).map(
          (q) => `\n  #${q.card} (${q.kind}): ${q.question}`,
        );
        return end(decision.exitCode, `${decision.reason}${questions.join('')}`);
      }

      const used = decision.action === 'resume' ? usage(dir, run) : { sessions: 0, costUsd: 0 };
      if (used.sessions >= runner.maxSessions) {
        return end(EXIT.needsUser, `limit of ${runner.maxSessions} sessions per run reached`);
      }
      const remaining = runner.maxBudgetUsdPerRun - used.costUsd;
      if (remaining < 0.01) {
        return end(EXIT.needsUser, `budget of US$ ${runner.maxBudgetUsdPerRun} per run reached`);
      }
      const budgetUsd = Number(Math.min(runner.maxBudgetUsdPerSession, remaining).toFixed(2));

      const sessionId = randomUUID();
      sessions += 1;
      const started = {
        at: now,
        sessionId,
        runId: decision.action === 'resume' ? run.runId : null,
        costUsd: budgetUsd,
        costKnown: false,
        state: 'started',
      };
      record(dir, started);
      log(`Session ${sessions}: ${decision.reason} (id ${sessionId}, up to US$ ${budgetUsd})`);
      const outcome = await launch({
        command: claude,
        args: sessionArgs({ prompt: decision.prompt, sessionId, config, budgetUsd }),
        dir,
        env,
        cards: decision.action === 'start' ? pending : [],
        timeoutMs: runner.sessionTimeoutMinutes * 60_000,
      });
      const finishedAt = clock();

      const after = store.readRun(dir);
      const created = decision.action === 'start' && after && after.runId !== run?.runId;
      const runId = decision.action === 'resume' ? run.runId : created ? after.runId : null;
      const { result } = outcome;
      // A session that left no cost may have spent all it was allowed to.
      const costUsd = result?.total_cost_usd ?? (outcome.error ? 0 : budgetUsd);
      // Recorded before anything that can fail.
      record(dir, {
        ...started,
        at: finishedAt,
        runId,
        created: Boolean(created),
        costUsd,
        costKnown: result?.total_cost_usd !== undefined,
        state: 'ended',
        subtype: result?.subtype ?? null,
        exitCode: outcome.exitCode,
        timedOut: outcome.timedOut,
      });
      mkdirSync(join(dir, '.agent', 'sessions'), { recursive: true });
      writeFileSync(join(dir, '.agent', 'sessions', `${sessionId}.json`), outcome.stdout ?? '');
      log(
        [
          `  ended: ${outcome.error ?? result?.subtype ?? `exit ${outcome.exitCode}`}` +
            `${outcome.timedOut ? ' (timeout)' : ''}, US$ ${costUsd.toFixed(2)}`,
          ...describeDenials(result),
        ].join('\n'),
      );

      try {
        release(dir, sessionId, config, finishedAt);
      } catch (error) {
        return end(EXIT.needsUser, `could not release the session lease: ${error.message}`);
      }
      if (outcome.interrupted) return end(EXIT.needsUser, 'interrupted');
      if (decision.action === 'start' && !created) {
        return end(
          EXIT.failed,
          `the session created no run: ${result?.result ?? outcome.error ?? 'no result'}`,
        );
      }
      pending = [];

      stalled = progressOf(after) === progressOf(run) ? stalled + 1 : 0;
      if (stalled === 0) continue;
      // An outside failure (usage limit, login, crash) says nothing about the card.
      const hitLimit = outcome.timedOut || result?.subtype === 'error_max_budget_usd';
      const broken = outcome.error || !result || result.is_error;
      if (broken && !hitLimit) {
        return end(
          EXIT.failed,
          `session failed: ${result?.result ?? outcome.error ?? 'no result'}`,
        );
      }
      if (
        stalled >= MAX_SESSIONS_WITHOUT_PROGRESS &&
        state.nextAction(after).action === 'continue'
      ) {
        log(giveUp(dir, env, finishedAt));
        stalled = 0;
      }
    }
  } finally {
    unlock();
  }
}
