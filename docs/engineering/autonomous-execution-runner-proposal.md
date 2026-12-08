# Proposal: Autonomous Execution Runner

**Status:** increment 1 is implemented but has never run a real Claude Code session. Increments 2 and
3 are not built. Builds on the [execution protocol](autonomous-execution-protocol.md).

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

## Decisions

Approved by the user on 2026-12-08:

1. Explicit allow list (Git, `gh`, `pnpm`, Docker for the disposable database, Trello); never
   `bypassPermissions`.
2. Sonnet, with a budget per session and per run: US$ 5 and US$ 15, 6 sessions per run and 60 minutes
   per session ([`config.json`](../../tools/agent/config.json)).
3. A web card does not move to Review without a browser check.
4. Manual trigger only.

## Usage

```bash
node tools/agent/runner.mjs --dry-run --cards 64   # report only: no session, nothing written
node tools/agent/runner.mjs --cards 64             # start a run for these cards
node tools/agent/runner.mjs                        # continue the unfinished run
touch .agent/stop                                  # stop after the current session; delete it later
```

`claude` and `pnpm` must be reachable: use `--claude <path>` or `CLAUDE_BIN` for the former. Before the
first session the runner checks the tools, the Claude and GitHub logins, the Docker daemon and the
Trello connector. Start it
from a clean working copy and do not use that checkout while it works. Ctrl+C stops the session.

Exit code: `0` finished or nothing to do, `1` something failed, `2` the user is needed (blocker, pause,
limit or interruption). Session outputs are in `.agent/sessions/`; costs in `.agent/runner.jsonl`.

## Behaviour

| Situation                                                  | What the runner does                                        |
| ---------------------------------------------------------- | ----------------------------------------------------------- |
| Run unfinished and active                                  | Starts a new session with `/run-ready-cards resume`         |
| Run blocked or paused, or lease held by another session    | Stops without a session                                     |
| Session limit or budget of the run reached                 | Stops; counted across restarts. Raise the limit to continue |
| Session ends                                               | Releases the lease of that session only                     |
| Two sessions in a row without a state change               | Blocks the card (pauses the run if the tree is dirty)       |
| Session failed for an outside reason, with no state change | Stops and leaves the card as it is                          |
| Session left no cost (crash, timeout)                      | Counts the whole session budget                             |
| The first session creates no run                           | Stops without a retry                                       |

A session is also recorded when it starts, so a runner that dies keeps counting it. A lock of the run
state is taken over only when the process that holds it is gone. At the end of a session, or on
timeout, every process it started is killed, including those that left its process group.

## Guard of runner sessions

The runner marks its sessions with `AGENT_RUNNER=1` and registers the guard hook itself (`--settings`).
For them [`policy.mjs`](../../tools/agent/policy.mjs) is an allow list that applies in every state of
the run; interactive sessions are not affected.

| Area       | Allowed                                                                                         |
| ---------- | ----------------------------------------------------------------------------------------------- |
| Git        | Read, branch creation, commit, and only `git push -u origin <type>/<name>`                      |
| GitHub CLI | `gh pr create`, `view`, `list`, `checks` in this repository                                     |
| pnpm       | Lint, typecheck, test, build, format, install, `db:generate`. Not `exec`, `add`, `db:migrate`   |
| Shell      | Plain commands: no substitutions, variables, redirections to files, `cd` or environment prefix  |
| State tool | No `answer`, `resume`, `abort`, `--force`, `--session`; `init` only for the runner's cards      |
| Files      | Inside the project; not `.git`, `.claude`, `.githooks`, `tools/agent`, `.agent` state or `.env` |
| Trello     | Read, comment, and move to In Progress or Review (list ids in `config.json`)                    |

A card that needs anything else is blocked.

Differences from the design above:

- `--cards` lets the runner start a run; the design only resumed an existing one.
- `--max-turns` is not listed by the help of Claude Code 2.1.337, so a wall-clock timeout replaces it.
- The skill goes through all cards of a run in one session; "one session per card" is not enforced.
- A card blocked by the runner gets no Trello comment.
- The browser rule for web cards is an instruction to the session, not an enforced check.

Neither the allow list nor the guard is a sandbox. A session can edit code, tests and `package.json`
scripts and then run them with `pnpm`, with the user's rights and outside these rules. Reading files is
not confined to the project. Containing that needs an isolated user or container, which is not built.

## Open technical risks

- Trello **writes** through the claude.ai connector in `-p` mode are not verified (a read worked). The
  connector was still `pending` when the session started.
- `gh` and Git credentials of an interactive login may be unavailable to a scheduled job.
- Subscription usage limits can stop a session at any point; the state must survive that (it is
  written after each step).
