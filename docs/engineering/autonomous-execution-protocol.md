# Autonomous Task Execution Protocol

How an AI agent executes authorized Trello cards one after another, keeps the state of that work on
disk, and recovers it in a later session. Decision:
[ADR-007](../architecture/decisions/ADR-007-autonomous-task-execution.md). It extends the
[session handoff protocol](session-handoff-protocol.md); it does not replace it.

## 1. Parts

| Part                                                                                                          | Job                                                                                        |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [`.claude/skills/run-ready-cards`](../../.claude/skills/run-ready-cards/SKILL.md)                             | The procedure the agent follows (select, execute, update Trello and GitHub, block, resume) |
| [`.claude/skills/handoff`](../../.claude/skills/handoff/SKILL.md)                                             | Writing HANDOFF.md, with or without a run                                                  |
| [`tools/agent/cli.mjs`](../../tools/agent/cli.mjs)                                                            | Deterministic rules: selection, order, transitions, evidence gates, ownership              |
| [`tools/agent/hook.mjs`](../../tools/agent/hook.mjs) + [`.claude/settings.json`](../../.claude/settings.json) | Claude Code hooks: recover state, snapshot it, protect user-only actions                   |
| [`tools/agent/config.json`](../../tools/agent/config.json)                                                    | Board and list names, authorization label, limits, required checks                         |
| `.agent/run.json`, `.agent/journal.jsonl` (Git-ignored)                                                       | State of the current run and its history                                                   |
| `HANDOFF.md` (Git-ignored)                                                                                    | Generated run table plus the narrative written by the agent                                |

The tool and the state are plain Node (no dependencies) and files, so another agent can use them. The
skills and hooks are Claude Code adapters.

## 2. Usage

Prepare the cards in **📋 Ready**:

- Describe each with at least `## Objective` and `## Acceptance Criteria`.
- Authorize it with the **green label**, or name it when starting the run.
- Order the list: top runs first. State dependencies in the description.

Then, in Claude Code, from a clean working copy:

```text
/run-ready-cards            # green-labelled cards, up to 3
/run-ready-cards 72 73      # only these (naming them authorizes them)
/run-ready-cards status     # report only
/run-ready-cards resume     # continue an unfinished run in this session
```

Only the user can start the skill (`disable-model-invocation`). Answer a blocker in plain language in
any session after `resume`. To give up a run: `node tools/agent/cli.mjs abort --reason "..."` from the
owning session (`claim` first).

## 3. Authorization

Invoking the skill is the explicit request that CLAUDE.md requires for committing, pushing and
opening pull requests, **limited to the cards selected into that run**. A card is selected only if it
is in Ready, is labelled or named, has the required sections and fits the limit.

Reserved to the user: merging, moving to Done, archiving, force-pushing, pushing to `main`, bypassing
Git hooks, anything outside this repository, secrets and permissions. A run ends with cards in
**👀 Review**, never in Done.

## 4. State model

```text
card:  queued ──start──▶ in_progress ──complete──▶ in_review
          ▲                   │
          └──answer── blocked ◀┘
card step:  claimed → implemented → validated → committed → pr_opened
run:   active ⇄ paused      active → waiting_human → active      → finished | aborted
```

The tool refuses, among others:

- a second card while one is in progress, or a card out of list order;
- starting on `main`, on another branch than declared, or with a dirty tree;
- `complete` without passing `lint`, `typecheck`, `test`, `build` and `ci`, a PR URL and the
  confirmation that Trello was updated;
- evidence from before the last code change (`checkpoint --step implemented` clears it);
- a new run while another is unfinished;
- changes from a session that does not own the run.

Two consecutive `failure` blockers stop the run.

## 5. Blockers and decisions

A blocker has a kind (`decision`, `external`, `dependency`, `failure`, `not_ready`), a
self-contained question and optional choices. It is stored in the state, shown in HANDOFF.md under
"Waiting for the user" and commented on the card. The run continues with the next card unless the
blocker stops it. When only blocked cards remain, the run is `waiting_human`.

## 6. Handoff

`HANDOFF.md` has two layers:

- **Generated block** (between `agent-run` markers): run status, cards, steps, checks, PRs, open
  questions, skipped cards, Git state. Rewritten by every state change and by the PreCompact and
  SessionEnd hooks, so it exists even if the session is cut off.
- **Narrative** (the sections of [HANDOFF_TEMPLATE.md](../../HANDOFF_TEMPLATE.md)): why, decisions,
  risks, next actions. Written by the agent; no script changes it.

## 7. Continuity: what each mechanism really does

| Mechanism                 | What it does here                                                                                                                  | What it does **not** do                                 |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Compaction                | Same session continues with a summary. PreCompact snapshots the state; SessionStart (`compact`) re-injects it and says to continue | Start a session                                         |
| `--resume` / `--continue` | Reopens an earlier conversation                                                                                                    | Happen by itself                                        |
| SessionStart hook         | Tells any new session that a run exists, its state and who owns it                                                                 | Start a session, or make it work on the run             |
| Stop hook                 | One reminder per turn if the owner stops with work left                                                                            | Keep a session alive after errors, limits or interrupts |
| SessionEnd hook           | Releases ownership, snapshots state                                                                                                | Start the next session                                  |
| Execution Runner          | Starts the next session when the user runs it ([details](autonomous-execution-runner-proposal.md))                                 | Start by itself; not yet tried with real sessions       |

**Recovery is automatic; starting is not.** A new session receives the state without anyone running
`/clear` or `/compact`, but somebody (the user, or the runner the user started) has to open it and ask
it to continue. Automatic compaction needs no action from the user.

A session that did not start the run is told not to work on it unless asked, so an unrelated question
never resumes autonomous work.

### Ownership

One session owns a run. Its lease is renewed by each state change and each end of turn and expires
after `leaseMinutes` (60). SessionEnd releases it at once. After a crash, wait for the expiry or, once
the user confirms the session is gone, `claim --force`.

## 8. What runs automatically in a clone

[`.claude/settings.json`](../../.claude/settings.json) registers one command,
`node tools/agent/hook.mjs`, for SessionStart, PreCompact, SessionEnd, Stop and PreToolUse (Bash and
Trello card writes), each limited to 15 seconds. It grants no permission and uses no network.

| Situation                                | What the hook does                                                                                                                                                  |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No run and no HANDOFF.md (a fresh clone) | Reads whether those files exist; no output, no writes                                                                                                               |
| HANDOFF.md present                       | SessionStart adds a one-line reminder to read it                                                                                                                    |
| Unfinished run                           | SessionStart describes it. Only for the owning session: writes `.agent/` and the HANDOFF.md block, runs `git status`, `git branch` and `git log`, reminds or denies |

**Risk to understand:** project hooks execute code from the working copy with your user's rights.
Claude Code asks for trust once per folder in interactive use, and `claude -p` runs them without
asking. After trusting the folder, checking out someone else's branch runs _their_ version of these
files. Review changes to `.claude/` and `tools/agent/` before checking out or opening an untrusted
branch, or start Claude Code with `--safe-mode`.

## 9. Verification

`pnpm test:agent` (also in CI) covers selection, transitions, evidence gates, blockers, ownership, the
handoff block and every hook, in throwaway Git repositories.

Checked once with real headless sessions (Claude Code 2.1.337, Haiku, throwaway repository,
2026-12-07):

- a new session received the run state through SessionStart;
- PreToolUse denied `git push -f`; the Stop hook reminded the session; SessionEnd released ownership;
- `/run-ready-cards status` worked in a later session;
- a manual compaction ran PreCompact and SessionStart (`compact`);
- the claude.ai Trello connector answered a read call in `-p` mode.

Those sessions ran before the command guard, hook timeouts and file checks were tightened in review; the
tightened versions are covered by `pnpm test:agent` only.

**Not verified:** a full run against the real board and GitHub; automatic (size-triggered)
compaction; the hooks inside the VS Code extension UI; Trello writes in headless mode.

## 10. Limitations

- **Unattended continuation is untried.** The [Execution Runner](autonomous-execution-runner-proposal.md)
  has only been tested with fake sessions.
- **Runner sessions are guarded separately**
  ([details](autonomous-execution-runner-proposal.md)); the rules above are for interactive runs.
- **Permissions are unchanged.** An interactive run still shows the permission prompts of the chosen
  permission mode; each one pauses the work until answered.
- **Evidence is self-reported.** The tool checks that results were recorded, not that the commands ran
  or that Trello was really updated. CI on the pull request is the independent check.
- **Card data is transcribed by the agent** into `.agent/ready.json`; the tool applies the rules to
  that file and cannot compare it with Trello.
- **The guard is not a security boundary.** It matches command text and Trello arguments (a script, an
  alias or an unusual quoting gets past it), applies only to the owning session of an active run, and
  lets calls through if the hook itself fails. Server-side branch protection, not this guard, is what
  must be relied on to protect `main`.
- **Hooks need `node` on the PATH** of the Claude Code process.
- **One working copy.** The lease protects the run state, not the files: another session in the same
  directory still sees branches change. Do not run other work in this checkout during a run.
- **Local state.** `.agent/` and HANDOFF.md do not travel with the repository.
- **Dependent cards stop at Review.** Cards branch from `main` and nothing is merged during a run, so a
  card that needs an unmerged one is blocked. `main` requires up-to-date branches, so merging several
  run PRs means updating each one in turn.
