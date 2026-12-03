# ADR-004: The AI assistant is an application orchestrator over public module APIs

- **Status:** Accepted
- **Date:** 2026-12-02
- **Related:** [ADR-001](ADR-001-modular-monolith-and-monorepo.md),
  [ADR-002](ADR-002-database-schema-per-module.md),
  [AI assistant architecture](../ai-assistant-architecture.md)

## Context

The product includes an assistant that investigates logistics problems and executes authorized
operations. Language models produce plausible but unverified output and can be steered by the text
they read (carrier statuses, notes, customer data). The business rules and data already live in
modules with public APIs, state machines and audited histories. The assistant must not become a
second, weaker way to read or change that data, and its actions must be accountable.

## Decision

1. `ai-assistant` is a regular module that **orchestrates**; it owns conversations, approval
   requests and the audit trail, and no business data or rule.
2. The model reaches the system **only through registered tools**. A tool is a typed adapter over
   one public use case exposed in another module's `index.ts`. Models never get a database
   connection, SQL, repositories or HTTP self-calls.
3. Dependencies are one-way: `ai-assistant → modules`. Business modules do not know about AI.
4. Each tool declares an **effect** in code: `read`, `write_low` or `write_sensitive`. Sensitive
   writes execute only after an explicit, audited human approval bound to the exact action.
5. Validation (Zod), authorization (`CallerContext`, the intersection of the user's and the
   assistant's permissions) and the module's own business rules run for every call, independent of
   the model.
6. State-changing calls are audited **before** they run; if the audit cannot be written, they do not
   run. Answers cite evidence references that must come from the same turn's tool results.
7. The model provider sits behind a `LanguageModel` port in `infrastructure/`. No autonomous or
   background agents in the MVP.

## Alternatives considered

- **Give the model read access to the database or a SQL tool.** Fastest to build, but bypasses
  module boundaries, authorization and business rules, and leaks personal data. Rejected.
- **Let the assistant call the HTTP API.** Reuses rules but adds a network hop, duplicates
  authentication handling and ties tools to HTTP shapes. Public module APIs give the same rules
  in-process (as ADR-001 intended).
- **Put AI logic inside each business module.** Spreads provider and prompt concerns everywhere and
  makes boundaries and audit inconsistent. Rejected.
- **Autonomous agents that act without a human request.** Higher risk and no authorization context;
  deferred beyond the MVP.

## Consequences

- Business rules are enforced once; HTTP and the assistant cannot diverge.
- Modules must expose the use cases the assistant needs through their public API; this is added
  incrementally, per tool.
- The assistant cannot be exposed before authentication exists; until then only read tools may be
  enabled, and approval and audit must exist before any `write_*` tool.
- Sensitive actions are slower by design (a human decides), and the audit trail grows with usage;
  retention and personal-data handling must be decided with authentication.
- Swapping the model vendor affects one adapter.
