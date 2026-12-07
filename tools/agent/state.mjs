// Pure rules of an execution run: selection, transitions, ownership. No I/O.
// See docs/engineering/autonomous-execution-protocol.md.

export const STEPS = ['claimed', 'implemented', 'validated', 'committed', 'pr_opened'];
export const BLOCKER_KINDS = ['decision', 'external', 'dependency', 'failure', 'not_ready'];
export const CHECK_RESULTS = ['pass', 'fail'];

export class ProtocolError extends Error {}

const fail = (message) => {
  throw new ProtocolError(message);
};

const isOpen = (card) => card.status === 'queued' || card.status === 'in_progress';

export const isUnfinished = (run) =>
  Boolean(run) && run.status !== 'finished' && run.status !== 'aborted';

export const openBlockers = (card) => card.blockers.filter((b) => b.answer === null);

/**
 * Decides which cards of the Ready list may be executed. A card is authorized only if the user
 * named it in the invocation (`only`) or put the authorization label on it. Order is list order.
 */
export function selectCards(cards, { config, only = [], max = config.run.maxCards }) {
  const selected = [];
  const skipped = [];
  const label = config.trello.authorizationLabel;

  for (const card of cards) {
    const skip = (reason) =>
      skipped.push({ number: card.number, title: card.title, url: card.url, reason });
    const named = only.includes(card.number);
    if (only.length > 0 && !named) skip('not named in this run');
    else if (!named && !(card.labels ?? []).includes(label)) {
      skip(`not authorized (no ${label} label and not named)`);
    } else {
      const sections = (card.sections ?? []).map((s) => s.toLowerCase());
      const missing = config.card.requiredSections.filter(
        (s) => !sections.includes(s.toLowerCase()),
      );
      if (missing.length > 0) skip(`not ready: missing section(s) ${missing.join(', ')}`);
      else if (selected.length >= max) skip(`over the limit of ${max} cards per run`);
      else selected.push(card);
    }
  }

  for (const number of only) {
    if (!cards.some((c) => c.number === number)) {
      skipped.push({ number, title: null, url: null, reason: 'not in the Ready list' });
    }
  }
  return { selected, skipped };
}

export function createRun(input, { config, only, max, sessionId, now }) {
  if (!input || !Array.isArray(input.cards)) fail('input must be { doneListId, cards: [] }');
  if (!input.doneListId) fail('doneListId is required (used to keep cards out of Done)');
  for (const card of input.cards) {
    if (!Number.isInteger(card.number) || !card.title) fail('every card needs number and title');
  }
  const { selected, skipped } = selectCards(input.cards, { config, only, max });
  if (selected.length === 0) {
    const detail = skipped.map((s) => `#${s.number}: ${s.reason}`).join('; ');
    fail(`no authorized card to run${detail ? ` (${detail})` : ' (Ready list is empty)'}`);
  }
  return {
    schema: 1,
    runId: `run-${now.replace(/[^0-9]/g, '').slice(0, 14)}`,
    status: 'active',
    statusReason: null,
    createdAt: now,
    updatedAt: now,
    trello: { doneListId: input.doneListId },
    owner: sessionId ? { sessionId, heartbeatAt: now } : null,
    consecutiveFailures: 0,
    cards: selected.map((c) => ({
      number: c.number,
      title: c.title,
      url: c.url ?? null,
      status: 'queued',
      step: null,
      branch: null,
      prUrl: null,
      note: null,
      nextAction: null,
      checks: {},
      blockers: [],
    })),
    skipped,
    git: null,
  };
}

function leaseIsFresh(run, { now, leaseMinutes }) {
  if (!run.owner) return false;
  return Date.parse(now) - Date.parse(run.owner.heartbeatAt) < leaseMinutes * 60_000;
}

/** Takes ownership of the run. Refused while another session holds a fresh lease. */
export function claim(run, { sessionId, now, leaseMinutes, force = false }) {
  if (!sessionId) fail('a session id is required to claim a run');
  if (!isUnfinished(run)) fail(`run ${run.runId} is ${run.status}`);
  const other = run.owner && run.owner.sessionId !== sessionId;
  if (other && !force && leaseIsFresh(run, { now, leaseMinutes })) {
    fail(
      `run is held by session ${run.owner.sessionId} (last activity ${run.owner.heartbeatAt}). ` +
        'Do not work on it; use --force only if the user confirms that session is gone.',
    );
  }
  run.owner = { sessionId, heartbeatAt: now };
}

export function assertOwner(run, sessionId) {
  if (!sessionId) fail('no session id (set AGENT_SESSION_ID or pass --session)');
  if (!run.owner || run.owner.sessionId !== sessionId) {
    fail('this session does not own the run; run `claim` first');
  }
}

function findCard(run, number) {
  return run.cards.find((c) => c.number === number) ?? fail(`card #${number} is not in this run`);
}

function activeCard(run, number) {
  const card = findCard(run, number);
  if (card.status !== 'in_progress') fail(`card #${number} is ${card.status}, not in_progress`);
  return card;
}

function assertActive(run) {
  if (run.status !== 'active') fail(`run is ${run.status}, not active`);
}

/** Recomputes the run status after a card leaves the queue. */
function settle(run) {
  if (run.cards.some(isOpen)) return;
  const waiting = run.cards.some((c) => c.status === 'blocked');
  run.status = waiting ? 'waiting_human' : 'finished';
  run.statusReason = waiting ? 'only blocked cards remain' : null;
}

export function startCard(run, number, { branch, baseBranch }) {
  assertActive(run);
  const card = findCard(run, number);
  const busy = run.cards.find((c) => c.status === 'in_progress');
  if (busy) fail(`card #${busy.number} is still in progress; cards run one at a time`);
  if (card.status !== 'queued') fail(`card #${number} is ${card.status}, not queued`);
  const next = run.cards.find((c) => c.status === 'queued');
  if (next !== card) fail(`card #${next.number} comes first (list order)`);
  if (!branch || branch === baseBranch) fail(`a card needs its own branch, not ${baseBranch}`);
  Object.assign(card, { status: 'in_progress', step: card.step ?? 'claimed', branch });
}

export function checkpoint(run, number, { step, note, nextAction }) {
  assertActive(run);
  const card = activeCard(run, number);
  if (step) {
    if (!STEPS.includes(step)) fail(`step must be one of ${STEPS.join(', ')}`);
    // Going back to `implemented` means the code changed: earlier evidence no longer applies.
    if (step === 'implemented') card.checks = {};
    card.step = step;
  }
  if (note !== undefined) card.note = note;
  if (nextAction !== undefined) card.nextAction = nextAction;
}

export function recordCheck(run, number, { check, result, detail, config, now }) {
  assertActive(run);
  const card = activeCard(run, number);
  if (!config.card.requiredChecks.includes(check)) {
    fail(`check must be one of ${config.card.requiredChecks.join(', ')}`);
  }
  if (!CHECK_RESULTS.includes(result)) fail(`result must be ${CHECK_RESULTS.join(' or ')}`);
  card.checks[check] = { result, at: now, detail: detail ?? null };
}

export function completeCard(run, number, { prUrl, trelloUpdated, config }) {
  assertActive(run);
  const card = activeCard(run, number);
  const missing = config.card.requiredChecks.filter((c) => card.checks[c]?.result !== 'pass');
  if (missing.length > 0) fail(`no passing result recorded for: ${missing.join(', ')}`);
  if (!/^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+$/.test(prUrl ?? '')) {
    fail('--pr must be a GitHub pull request URL');
  }
  if (!trelloUpdated) fail('move the card to Review and comment first, then pass --trello-updated');
  Object.assign(card, { status: 'in_review', step: 'pr_opened', prUrl, nextAction: null });
  run.consecutiveFailures = 0;
  settle(run);
}

export function blockCard(run, number, { kind, question, options, stopRun, config, now }) {
  assertActive(run);
  const card = findCard(run, number);
  if (!isOpen(card)) fail(`card #${number} is ${card.status}`);
  if (!BLOCKER_KINDS.includes(kind)) fail(`kind must be one of ${BLOCKER_KINDS.join(', ')}`);
  if (!question) fail('--question is required: what exactly does the user have to decide or fix?');
  card.blockers.push({ kind, question, options: options ?? [], at: now, answer: null });
  card.status = 'blocked';
  if (kind === 'failure') run.consecutiveFailures += 1;
  settle(run);
  if (run.status !== 'active') return;
  if (stopRun) {
    run.status = 'waiting_human';
    run.statusReason = `card #${number} blocks the whole run`;
  } else if (run.consecutiveFailures >= config.run.maxConsecutiveFailures) {
    run.status = 'waiting_human';
    run.statusReason = `${run.consecutiveFailures} consecutive failures`;
  }
}

export function answerBlocker(run, number, { answer, now }) {
  if (!isUnfinished(run)) fail(`run is ${run.status}`);
  const card = findCard(run, number);
  if (card.status !== 'blocked') fail(`card #${number} is not blocked`);
  if (!answer) fail('--answer is required');
  for (const blocker of openBlockers(card)) Object.assign(blocker, { answer, answeredAt: now });
  card.status = 'queued';
  run.status = 'active';
  run.statusReason = null;
  run.consecutiveFailures = 0;
}

export function setRunStatus(run, status, reason) {
  if (!isUnfinished(run)) fail(`run is ${run.status}`);
  if (status === 'active' && !run.cards.some(isOpen)) fail('no card left to run');
  run.status = status;
  run.statusReason = reason ?? null;
  if (status === 'active') run.consecutiveFailures = 0;
}

/**
 * The single answer to "what happens now?", used by hooks, the skill and a future runner.
 * `action`: continue | waiting_human | paused | finished | none
 */
export function nextAction(run) {
  if (!run) return { action: 'none' };
  if (run.status === 'finished' || run.status === 'aborted') {
    return { action: 'finished', runId: run.runId };
  }
  if (run.status !== 'active') {
    return {
      action: run.status,
      runId: run.runId,
      reason: run.statusReason,
      questions: run.cards.flatMap((c) =>
        c.status === 'blocked'
          ? openBlockers(c).map((b) => ({ card: c.number, kind: b.kind, question: b.question }))
          : [],
      ),
    };
  }
  const card =
    run.cards.find((c) => c.status === 'in_progress') ??
    run.cards.find((c) => c.status === 'queued');
  return {
    action: 'continue',
    runId: run.runId,
    card: card.number,
    cardStatus: card.status,
    step: card.step,
    branch: card.branch,
    nextAction: card.nextAction,
  };
}
