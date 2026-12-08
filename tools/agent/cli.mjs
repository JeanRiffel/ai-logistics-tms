#!/usr/bin/env node
// Command line of the execution protocol. Usage: node tools/agent/cli.mjs <command> [options]
import { readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

import { cliRefusal } from './policy.mjs';
import * as state from './state.mjs';
import * as store from './store.mjs';

const HELP = `Commands:
  init --input <file.json> [--only 72,73] [--max N]   select authorized Ready cards, start a run
  status [--json]                                     show the run
  next                                                JSON: what happens now
  claim [--force]                                     take ownership in this session
  start --card N --branch <name>                      begin a card (on its branch, clean tree)
  checkpoint --card N [--step s] [--note t] [--next t]
  check --card N --name lint|typecheck|test|build|ci --result pass|fail [--detail t]
  complete --card N --pr <url> --trello-updated       card reached Review
  block --card N --kind k --question t [--option t]... [--stop-run]
  answer --card N --answer t                          record the user's decision, requeue
  pause --reason t | resume | abort --reason t
  handoff                                             refresh the generated block of HANDOFF.md`;

const OPTIONS = {
  input: { type: 'string' },
  only: { type: 'string' },
  max: { type: 'string' },
  json: { type: 'boolean' },
  force: { type: 'boolean' },
  session: { type: 'string' },
  card: { type: 'string' },
  branch: { type: 'string' },
  step: { type: 'string' },
  note: { type: 'string' },
  next: { type: 'string' },
  name: { type: 'string' },
  result: { type: 'string' },
  detail: { type: 'string' },
  pr: { type: 'string' },
  'trello-updated': { type: 'boolean' },
  kind: { type: 'string' },
  question: { type: 'string' },
  option: { type: 'string', multiple: true },
  'stop-run': { type: 'boolean' },
  answer: { type: 'string' },
  reason: { type: 'string' },
};

const toNumber = (value, flag) => {
  const number = Number(String(value).replace('#', ''));
  if (!Number.isInteger(number) || number <= 0) {
    throw new state.ProtocolError(`${flag} must be a positive integer`);
  }
  return number;
};

export function execute(argv, { env = process.env, now = new Date().toISOString() } = {}) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: OPTIONS,
    allowPositionals: true,
  });
  const [command] = positionals;
  const dir = store.projectDir(env);
  const config = store.loadConfig();
  const sessionId = values.session ?? env.AGENT_SESSION_ID ?? env.CLAUDE_CODE_SESSION_ID ?? null;

  const refusal = cliRefusal(command, values, env);
  if (refusal) throw new state.ProtocolError(`runner session: ${refusal}`);

  if (!command || command === 'help') return HELP;
  if (command === 'status') {
    const run = store.readRun(dir);
    if (values.json) return JSON.stringify(run, null, 2);
    return run ? store.renderRun(run) : 'No execution run.';
  }
  if (command === 'next') return JSON.stringify(state.nextAction(store.readRun(dir)));

  return store.withLock(dir, () => {
    store.assertHandoffWritable(dir);
    let run = store.readRun(dir);
    const save = (event) => {
      run.updatedAt = now;
      if (run.owner?.sessionId === sessionId && sessionId) run.owner.heartbeatAt = now;
      run.git = store.gitSnapshot(dir, config, now);
      store.writeRun(dir, run, { command, ...event });
      store.writeHandoffBlock(dir, run);
    };

    if (command === 'init') {
      if (state.isUnfinished(run)) {
        throw new state.ProtocolError(
          `run ${run.runId} is still ${run.status}; resume or abort it before starting another`,
        );
      }
      if (!values.input) throw new state.ProtocolError('--input is required');
      const input = JSON.parse(readFileSync(values.input, 'utf8'));
      const previous = run;
      run = state.createRun(input, {
        config,
        only: values.only ? values.only.split(',').map((v) => toNumber(v, '--only')) : [],
        max: values.max ? toNumber(values.max, '--max') : config.run.maxCards,
        sessionId,
        now,
      });
      if (previous) {
        renameSync(join(dir, '.agent', 'run.json'), join(dir, '.agent', `${previous.runId}.json`));
      }
      save({ cards: run.cards.map((c) => c.number) });
      return store.renderRun(run);
    }

    if (!run) throw new state.ProtocolError('no execution run; use init');

    if (command === 'claim') {
      state.claim(run, {
        sessionId,
        now,
        leaseMinutes: config.run.leaseMinutes,
        force: values.force,
      });
      save({ sessionId, force: Boolean(values.force) });
      return JSON.stringify(state.nextAction(run));
    }
    if (command === 'handoff') {
      run.git = store.gitSnapshot(dir, config, now);
      return `Updated ${store.writeHandoffBlock(dir, run)}`;
    }

    state.assertOwner(run, sessionId);
    const card = values.card ? toNumber(values.card, '--card') : null;
    const needCard = () => {
      if (card === null) throw new state.ProtocolError('--card is required');
      return card;
    };
    const requireCleanTree = () => {
      const snapshot = store.gitSnapshot(dir, config, now);
      if (!snapshot) throw new state.ProtocolError('cannot read the Git state');
      if (snapshot.dirty.length > 0) {
        throw new state.ProtocolError(
          `working tree is not clean (commit this card's work on its branch):\n${snapshot.dirty.join('\n')}`,
        );
      }
      return snapshot;
    };

    switch (command) {
      case 'start': {
        const snapshot = requireCleanTree();
        if (snapshot.branch !== values.branch) {
          throw new state.ProtocolError(
            `current branch is "${snapshot.branch}", not "${values.branch}"; create or switch first`,
          );
        }
        state.startCard(run, needCard(), {
          branch: values.branch,
          baseBranch: config.git.baseBranch,
        });
        break;
      }
      case 'checkpoint':
        state.checkpoint(run, needCard(), {
          step: values.step,
          note: values.note,
          nextAction: values.next,
        });
        break;
      case 'check':
        state.recordCheck(run, needCard(), {
          check: values.name,
          result: values.result,
          detail: values.detail,
          config,
          now,
        });
        break;
      case 'complete':
        requireCleanTree();
        state.completeCard(run, needCard(), {
          prUrl: values.pr,
          trelloUpdated: values['trello-updated'],
          config,
        });
        break;
      case 'block': {
        const target = run.cards.find((c) => c.number === needCard());
        // Work already started must not leak into the next card.
        if (target?.status === 'in_progress') requireCleanTree();
        state.blockCard(run, card, {
          kind: values.kind,
          question: values.question,
          options: values.option,
          stopRun: values['stop-run'],
          config,
          now,
        });
        break;
      }
      case 'answer':
        state.answerBlocker(run, needCard(), { answer: values.answer, now });
        break;
      case 'pause':
        state.setRunStatus(run, 'paused', values.reason);
        break;
      case 'resume':
        state.setRunStatus(run, 'active');
        break;
      case 'abort':
        state.setRunStatus(run, 'aborted', values.reason);
        break;
      default:
        throw new state.ProtocolError(`unknown command "${command}"\n${HELP}`);
    }
    save({ card, step: values.step, result: values.result });
    return JSON.stringify(state.nextAction(run));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.stdout.write(`${execute(process.argv.slice(2))}\n`);
  } catch (error) {
    process.stderr.write(`error: ${error.message}\n`);
    process.exitCode = 1;
  }
}
