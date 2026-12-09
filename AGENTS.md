# AGENTS.md

Instructions for AI coding agents (OpenAI Codex and any other tool that reads `AGENTS.md`).

The working agreement for this repository is [CLAUDE.md](CLAUDE.md) and it applies to **every**
agent, whichever tool you are. Read it completely before changing anything; it is the single source
of rules and is not repeated here. [CONTRIBUTING.md](CONTRIBUTING.md) holds the Git workflow.

Pay particular attention to:

- **Git:** never change `main`; work on a branch; do not commit, push, merge or open pull requests
  unless the user asks.
- **Session handoff:** when continuing existing work, read `HANDOFF.md` (local and Git-ignored; may not exist) and verify it
  against the repository, never committing it; before ending substantial work, rewrite it from
  [HANDOFF_TEMPLATE.md](HANDOFF_TEMPLATE.md). See CLAUDE.md, section "Session handoff", and
  [docs/engineering/session-handoff-protocol.md](docs/engineering/session-handoff-protocol.md).

- **Execution runs:** if `.agent/run.json` exists, see
  [docs/engineering/autonomous-execution-protocol.md](docs/engineering/autonomous-execution-protocol.md)
  and do not continue the run: automatic execution is disabled.

Tool-specific notes belong in this file only if they do not exist in CLAUDE.md. `apps/web/AGENTS.md`
is a separate, framework-generated file for the Next.js app.
