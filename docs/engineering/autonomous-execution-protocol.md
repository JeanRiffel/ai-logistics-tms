# Autonomous Task Execution Protocol

> **Automatic execution is disabled (2026-12-08).** The `/run-ready-cards` skill, the Stop hook and
> the Execution Runner were removed: the project does not want agents that act without supervision.
> What remains is the state tool and the hooks that record and protect state. Nothing starts or
> continues work.

Rules to keep the state of work on Trello cards on disk. Decision:
[ADR-007](../architecture/decisions/ADR-007-autonomous-task-execution.md). It extends the
[session handoff protocol](session-handoff-protocol.md); it does not replace it.

## 1. Parts

| Part                                                                                                          | Job                                                                           |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| [`.claude/skills/handoff`](../../.claude/skills/handoff/SKILL.md)                                             | Writing HANDOFF.md, with or without a run                                     |
| [`tools/agent/cli.mjs`](../../tools/agent/cli.mjs)                                                            | Deterministic rules: selection, order, transitions, evidence gates, ownership |
| [`tools/agent/hook.mjs`](../../tools/agent/hook.mjs) + [`.claude/settings.json`](../../.claude/settings.json) | Claude Code hooks: recover state, snapshot it, protect user-only actions      |
| [`tools/agent/config.json`](../../tools/agent/config.json)                                                    | Board and list names, authorization label, limits, required checks            |
| `.agent/run.json`, `.agent/journal.jsonl` (Git-ignored)                                                       | State of the current run and its history                                      |
| `HANDOFF.md` (Git-ignored)                                                                                    | Generated run table plus the narrative written by the agent                   |

The tool and the state are plain Node (no dependencies) and files, so another agent can use them. The
skills and hooks are Claude Code adapters.

## 2. Usage

There is no command that executes cards. Ask for one task at a time and follow it. The state tool can
still be called by hand: `node tools/agent/cli.mjs help`.

## 3. Authorization

Nothing here authorizes commits, pushes or pull requests: each needs the user's request. Merging,
moving to Done, archiving, force-pushing and pushing to `main` always need the user.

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

| Mechanism                 | What it does here                                                                                                                  | What it does **not** do                     |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Compaction                | Same session continues with a summary. PreCompact snapshots the state; SessionStart (`compact`) re-injects it and says to continue | Start a session                             |
| `--resume` / `--continue` | Reopens an earlier conversation                                                                                                    | Happen by itself                            |
| SessionStart hook         | Tells any new session that a run exists, its state and who owns it                                                                 | Start a session, or make it work on the run |
| SessionEnd hook           | Releases ownership, snapshots state                                                                                                | Start the next session                      |

**State is recovered; work is not.** A new session is told that a run exists and not to continue it.

### Ownership

One session owns a run. Its lease is renewed by each state change and each end of turn and expires
after `leaseMinutes` (60). SessionEnd releases it at once. After a crash, wait for the expiry or, once
the user confirms the session is gone, `claim --force`.

## 8. What runs automatically in a clone

[`.claude/settings.json`](../../.claude/settings.json) registers one command,
`node tools/agent/hook.mjs`, for SessionStart, PreCompact, SessionEnd and PreToolUse (Bash and
Trello card writes), each limited to 15 seconds. It grants no permission and uses no network.

| Situation                                | What the hook does                                                                                                                                       |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No run and no HANDOFF.md (a fresh clone) | Reads whether those files exist; no output, no writes                                                                                                    |
| HANDOFF.md present                       | SessionStart adds a one-line reminder to read it                                                                                                         |
| Unfinished run                           | SessionStart describes it. Only for the owning session: writes `.agent/` and the HANDOFF.md block, runs `git status`, `git branch` and `git log`, denies |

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
- PreToolUse denied `git push -f`; SessionEnd released ownership;
- a manual compaction ran PreCompact and SessionStart (`compact`);
- the claude.ai Trello connector answered a read call in `-p` mode.

Those sessions ran before the command guard, hook timeouts and file checks were tightened in review; the
tightened versions are covered by `pnpm test:agent` only.

**Not verified:** a full run against the real board and GitHub; automatic (size-triggered)
compaction; the hooks inside the VS Code extension UI; Trello writes in headless mode.

## 10. Limitations

- **No unattended execution,** by decision ([removed runner](autonomous-execution-runner-proposal.md)).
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
