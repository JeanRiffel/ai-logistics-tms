# Session Handoff Protocol

How work is carried from one AI coding session to the next without losing context. It applies to
Claude Code, OpenAI Codex and any other agent that reads repository instructions
([CLAUDE.md](../../CLAUDE.md), [AGENTS.md](../../AGENTS.md)). The agent rules are in CLAUDE.md
(section "Session handoff"); this document explains the reasoning and the details.

## 1. The problem

An agent session has no memory beyond its context window. When a session ends, hits its limit or
is handed to another tool, the next one starts with only the repository. Typical losses:

- **What was done and what was not.** Half-finished work looks finished, or finished work is redone.
- **Why.** A decision made in conversation (and rejected alternatives) is lost, then re-litigated or reversed.
- **What was verified.** The next agent cannot tell "tests passed" from "I think it works".
- **Uncommitted state.** Local changes that belong to a task but are in no commit and in no document.

Git history, ADRs and specifications already record the durable parts. The handoff covers only the
gap: the transient state of work in flight.

## 2. Terms

| Term                   | Meaning                                                                                                                                                                                                                                                                                 |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Context compaction** | The same agent summarizes its own conversation to continue in the same session. Automatic, lossy, private to that session; nothing is written to the repo.                                                                                                                              |
| **Session handoff**    | An agent ends a session and writes the state of the work to a file in the repository so a _later_ session (same or different agent, or a person) can continue. This protocol.                                                                                                           |
| **Agent handoff**      | Control of a task passes between agents (or from an agent to a person), possibly at the same time. It needs everything a session handoff has, plus agreement about who owns the working tree. This protocol supports it, but concurrent work by two agents on one tree is out of scope. |

## 3. Architecture

Three artifacts, each with one job:

| Artifact                                                    | Job                                                         | Lifetime                     |
| ----------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------- |
| [CLAUDE.md](../../CLAUDE.md) / [AGENTS.md](../../AGENTS.md) | Tell any agent _when and how_ to read and write the handoff | Permanent                    |
| `HANDOFF.md` (repo root, **Git-ignored**)                   | Current transferable state of the work in flight            | Local, overwritten each time |
| [HANDOFF_TEMPLATE.md](../../HANDOFF_TEMPLATE.md)            | Structure of HANDOFF.md                                     | Permanent                    |

Design choices:

- **One file, overwritten.** HANDOFF.md is a snapshot, not a log. It is **local and Git-ignored** (`.gitignore`): it is branch-specific and changes constantly, so it is never committed, and there is no file history. Only `HANDOFF_TEMPLATE.md` and this document are versioned.
- **Pointers, not copies.** The handoff links to specs, ADRs, Trello cards and code instead of repeating them, so it cannot contradict them for long.
- **AGENTS.md is a pointer to CLAUDE.md.** Codex and several other tools read AGENTS.md; Claude Code reads CLAUDE.md. A single source of rules avoids drift.
- **Evidence tags.** Every claim is `[verified]`, `[assumed]` or `[needs human]`. A handoff is a claim by a previous session; the tags tell the next one what to re-check.
- **Narrative by hand.** The agent writes the sections deliberately, which keeps them short and meaningful. During an [execution run](autonomous-execution-protocol.md), a script and hooks maintain only a delimited generated block (run state and Git snapshot) and never touch the narrative.

## 4. Responsibilities

### Outgoing agent (before ending a substantial session, or at a milestone)

1. Inspect the real state: `git branch --show-current`, `git log -1 --oneline`, `git status --short`.
2. Write HANDOFF.md from [HANDOFF_TEMPLATE.md](../../HANDOFF_TEMPLATE.md), replacing the previous content entirely (carry forward anything still true).
3. List incomplete work explicitly, with the exact next steps.
4. Record validation with the exact command and outcome. List checks that were not run as `not run`. Never claim a pass that was not executed in this session.
5. Tag assumptions and open questions (`[assumed]`, `[needs human]`).
6. Never commit it (it is ignored; do not `git add -f`). Leave Git as it was: writing a handoff does **not** authorize committing, pushing, merging or opening a pull request.
7. Tell the user the handoff was updated and what needs their decision.

Do not paste conversation history, secrets or large code. Do not put temporary notes into permanent docs (specs, ADRs, architecture); if a decision is lasting, write an ADR instead and link it.

### Incoming agent (when continuing existing work)

1. Read CLAUDE.md/AGENTS.md, then HANDOFF.md if it exists in the working copy. If it does not, there is no handoff: start from the repository, the task and the user.
2. Check the handoff against reality: current branch, latest commit, `git status`, that listed files exist, that "completed" work is present in the diff.
3. Treat every difference as a finding. Trust the repository over the handoff, and say so in the first message to the user.
4. Re-run the validations you will rely on; do not inherit another session's "passed".
5. Resolve `[needs human]` items by asking, not guessing.
6. Continue with the next actions, then overwrite the handoff at the next milestone or at the end.

If the handoff concerns a different task than the user's request, say so and ask before using it.

## 5. Recommended workflow

```
start ─▶ read rules + HANDOFF.md ─▶ verify against git/repo ─▶ report differences
  ─▶ work (update HANDOFF.md at milestones) ─▶ validate ─▶ rewrite HANDOFF.md ─▶ tell the user
```

Milestones worth an update: a use case or screen finished, a decision taken, a blocker found, a
validation run (especially a failing one), before a long or risky step.

## 6. Multiple agents

The protocol relies only on files and plain-text instructions:

| Agent        | Entry point                                                                       |
| ------------ | --------------------------------------------------------------------------------- |
| Claude Code  | Loads CLAUDE.md automatically; its "Session handoff" section applies              |
| OpenAI Codex | Loads AGENTS.md automatically, which points to CLAUDE.md                          |
| Others       | Any agent told to "follow the repository instructions" reaches the same two files |

The handoff must be enough on its own: private memory is not relied on, and the Claude Code skills and
hooks of the [execution protocol](autonomous-execution-protocol.md) only help to read and keep it. Tool-specific memory may hold extra hints but never replaces it.

## 7. Limitations and risks

- **Stale or wrong handoff.** The file is only as good as the last write. Mitigation: verify before trusting; a stale handoff is worse than none, so overwrite rather than append.
- **Unrecorded sessions.** A session that crashes or is cut off never writes it. Mitigation: update at milestones, not only at the end; the repository is still authoritative.
- **Self-reported validation.** Results are the writing agent's account. Mitigation: record the exact command; re-run what matters.
- **Local only.** Because HANDOFF.md is not committed, it does not travel with `git push`/`clone`, and it is lost if the working copy is deleted. Moving work to another machine or a cloud agent requires copying the file by hand. The branch and Git state it records may then differ from the new checkout: verify before trusting. This is the price of avoiding branch-specific, constantly changing content in history.
- **Sensitive data.** The file is not committed, but it can still be pasted into tickets or chats. Keep secrets, credentials and personal data out of it.
- **Concurrent agents.** Two agents editing one working tree or one HANDOFF.md will conflict. Not supported.
- **Instruction ignorance.** An agent that does not read the instruction files skips the protocol. Mitigation: the user can ask for it explicitly ("continue from HANDOFF.md").
- **Cost.** Writing and verifying costs tokens and attention. Skip it for trivial sessions: the rule applies to _substantial_ work.
