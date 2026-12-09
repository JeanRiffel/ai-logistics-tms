# ADR-007: Autonomous task execution protocol

- **Status:** Rejected (2026-12-08). The project does not want agents that act without supervision.
  Everything this decision introduced, and the Execution Runner built on it (pull requests #55 and
  #56), was removed. The text below is kept as a record; do not rebuild it without a new decision.
- **Date:** 2026-12-07

## Context

Cards are delivered one at a time with the user prompting each step. We want an agent to execute
several authorized cards in sequence and to survive compaction, session ends and tool limits. The
session handoff protocol deliberately had no automation: that is not enough for a queue, where order,
evidence and ownership must not depend on a model remembering them.

## Decision

1. The procedure is a user-invoked Claude Code skill; invoking it authorizes commit, push and pull
   request for the selected cards only. Merge and Done stay with the user.
2. A card is authorized by being in Ready **and** carrying the green label or being named.
3. Run state is a local, Git-ignored JSON file changed only through a dependency-free Node tool that
   enforces order, evidence gates and single ownership.
4. `HANDOFF.md` keeps its role. Scripts write only a delimited generated block; the narrative is still
   written by the agent.
5. Project hooks recover and snapshot state and deny user-only actions during a run. They never start
   sessions.
6. Starting new sessions belongs to a separate Execution Runner, outside this decision.

## Alternatives considered

- **Instructions only (skill and CLAUDE.md):** no enforcement, no machine-readable state for a runner.
- **State in Trello comments or committed files:** travels between machines, but is slow to parse or
  pollutes history.
- **Claude's task list or auto-memory:** tool-private and not a contract another program can read.
- **Agent SDK application now:** a dependency before the protocol has been used.

## Consequences

- Recovery after compaction or a new session is automatic; continuation still needs a trigger.
- The repository now runs hooks on every Claude Code session here; they stay silent without a run or a
  handoff file.
- The guard and the recorded evidence reduce mistakes but are not security controls.
- Local state ties a run to one working copy.
