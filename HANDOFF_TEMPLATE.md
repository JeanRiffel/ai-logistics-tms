<!--
Template for HANDOFF.md. HANDOFF.md is a local, Git-ignored snapshot: never commit it.
Copy this file to HANDOFF.md and fill every section; write "None" or
"Not applicable" instead of deleting one. Delete these comments when done.
Rules (full protocol: docs/engineering/session-handoff-protocol.md):
- Be brief and specific. Link files and docs; do not paste conversation history or code.
- Tag every claim: [verified] you checked it in this session and say how (command, file read);
  [assumed] you believe it but did not check; [needs human] a person must confirm or decide.
- Never write that something passed unless you ran it in this session. Record command, date and
  exact outcome. "Not run" is a valid result.
- Never put secrets, tokens or personal data here.
-->

# Session Handoff

## 1. Metadata

- **Last updated:** YYYY-MM-DDTHH:MMZ (UTC)
- **Written by:** agent name and model (e.g. Claude Code / Codex / other)
- **Task source:** ticket, card or user request this work belongs to (link if any)

## 2. Current objective

One or two sentences: what the work is meant to achieve and what "done" means (reference the
acceptance criteria instead of copying them).

## 3. Current status

One of: `not started` · `in progress` · `blocked` · `ready for review` · `done`. Add one sentence of context.

## 4. Completed work

- [verified|assumed] item — files or modules touched

## 5. Work in progress

Half-finished work the next agent must know about: what exists, what is missing, where it stands.

- item — state — files

## 6. Technical decisions

Decisions made during this work that are not already in an ADR or spec. Link ADRs/specs that apply.

| Decision | Reason | Where recorded |
| -------- | ------ | -------------- |

## 7. Important files and modules

| Path | Why it matters |
| ---- | -------------- |

## 8. Git state

Captured with `git branch --show-current`, `git log -1 --oneline`, `git status --short`.

- **Branch:**
- **Latest commit:**
- **Uncommitted changes:** list, or "clean"
- **Remote / pull request:** pushed? PR number or "none"
- **Commit separation:** which changes belong together and which must not be committed with them (e.g. unrelated files)

## 9. Validation performed

| Check (exact command) | Date/time | Result | Notes |
| --------------------- | --------- | ------ | ----- |

Checks that were **not** run must be listed with the result `not run`.

## 10. Known issues and blockers

- issue — impact — [verified|assumed]

## 11. Pending decisions

- decision — options — who decides — [needs human]

## 12. Next recommended actions

Ordered, concrete, each small enough to start without further research.

1.

## 13. Instructions and constraints for the next agent

Constraints specific to this work (what not to touch, what needs approval first). The repository
rules in CLAUDE.md / AGENTS.md always apply and are not repeated here.

-

## 14. Verified facts vs. assumptions

- **Verified:** facts confirmed in this session, with how.
- **Assumed:** things believed but not checked.
- **Needs human confirmation:** open questions only a person can answer.
