---
name: handoff
description: Write or refresh HANDOFF.md so a later session can continue the work. Use at milestones and before ending substantial work.
---

# Write the session handoff

Rules: `docs/engineering/session-handoff-protocol.md`. Structure: `HANDOFF_TEMPLATE.md`.

1. Collect real state: `git branch --show-current`, `git log -1 --oneline`, `git status --short`.
2. Write the numbered sections of the template, replacing outdated content and carrying forward what
   is still true: why, decisions, risks, exact next actions.
3. Tag claims `[verified]`, `[assumed]` or `[needs human]`. Checks not run are `not run`.
4. No secrets, no conversation history. Never commit `HANDOFF.md`.
