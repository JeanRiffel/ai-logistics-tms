---
name: handoff
description: Write or refresh HANDOFF.md so a later session can continue the work. Use at milestones and before ending substantial work.
---

# Write the session handoff

Rules: `docs/engineering/session-handoff-protocol.md`. Structure: `HANDOFF_TEMPLATE.md`.

1. Collect real state: `git branch --show-current`, `git log -1 --oneline`, `git status --short`.
2. If an execution run exists (`node tools/agent/cli.mjs status`), run
   `node tools/agent/cli.mjs handoff`. Leave the block between the `agent-run` markers untouched.
3. Write the numbered sections of the template around it, replacing outdated content and carrying
   forward what is still true. Do not repeat the generated table; add what it cannot know: why,
   decisions, risks, exact next actions.
4. Tag claims `[verified]`, `[assumed]` or `[needs human]`. Checks not run are `not run`.
5. No secrets, no conversation history. Never commit `HANDOFF.md`.
