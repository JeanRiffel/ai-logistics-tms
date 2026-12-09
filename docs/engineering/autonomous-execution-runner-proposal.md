# Proposal: Autonomous Execution Runner

**Status:** not built. It was implemented (pull requests #55 and #56) and removed on 2026-12-08: the
project does not want sessions that act without supervision. It was never run with real Claude Code
sessions. The design below is kept as a record. Builds on the
[execution protocol](autonomous-execution-protocol.md).

## Goal

Start the next session without the user, until the run is finished or needs a person.

## Design

A small local program, `tools/agent/runner.mjs`, plain Node without dependencies. It decides nothing
about the work: it reads the protocol state and starts Claude Code.

```text
preflight ─▶ loop:
  stop file present, or budget / session limit reached ─▶ exit
  cli next
    finished | none  ─▶ report, exit 0
    waiting_human | paused ─▶ notify the user, exit
    continue ─▶ claude -p "/run-ready-cards resume" --session-id <new uuid>
                  --output-format json --max-budget-usd X --max-turns N
                  --permission-mode dontAsk --allowedTools <list>
               ─▶ record cost and result ─▶ compare state with before
                  no progress twice ─▶ block the card (failure)
```

| Concern          | Proposal                                                                                                                                                                                |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Session boundary | One session per card attempt: fresh context, state from disk. Compaction handles long cards                                                                                             |
| Isolation        | A dedicated `git worktree`, so the user's checkout is never switched. State stays in one place through `AGENT_PROJECT_DIR`, which needs a separate setting for the code directory first |
| Permissions      | Explicit allow list; `dontAsk` denies everything else. Never `bypassPermissions`                                                                                                        |
| Limits           | Cards per run, sessions per card, cost per session and per run, wall-clock timeout                                                                                                      |
| Crash            | The runner knows the session id of its dead child and may release that lease only                                                                                                       |
| Verification     | Before accepting `in_review`, the runner checks the PR and its CI with `gh` itself                                                                                                      |
| Stop             | A `.agent/stop` file, checked between sessions; Ctrl+C forwards SIGINT                                                                                                                  |
| Notification     | Final report on the terminal and a comment on blocked cards; others later                                                                                                               |
| Trigger          | Manual command first; a systemd timer only after several supervised runs                                                                                                                |

## Alternatives

| Option                      | Why not first                                                                                                                           |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Agent SDK program           | Adds a dependency; `claude -p` already gives what is needed                                                                             |
| Cloud scheduled tasks       | Fresh clone: local state is lost, so state would have to move to Trello or the repository. Worth revisiting to run with the machine off |
| `/loop`, CronCreate         | Live inside one session and stop with it                                                                                                |
| A hook that spawns `claude` | Hidden recursion, no budget or stop control                                                                                             |

## Increments

1. Runner with `--dry-run`, then one real card, supervised.
2. Separate worktree, independent PR/CI verification, cost limits.
3. Several cards, notifications, optional timer.

## Decisions needed before building

1. Permission model: the exact allow list (Git, `gh`, `pnpm`, Docker for disposable databases, Trello).
2. Budget per session and per run, and the model.
3. Whether web cards may go to Review without the browser check done today by hand.
4. Manual trigger only, or scheduled.

## Open technical risks

- Trello **writes** through the claude.ai connector in `-p` mode are not verified (a read worked). The
  connector was still `pending` when the session started.
- `gh` and Git credentials of an interactive login may be unavailable to a scheduled job.
- Subscription usage limits can stop a session at any point; the state must survive that (it is
  written after each step).
