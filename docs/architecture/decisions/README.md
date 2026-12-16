# Architecture Decision Records

Significant, hard-to-reverse decisions are recorded here. ADRs are immutable once accepted: to
change a decision, write a new ADR that supersedes the old one and update the old one's status.

| ADR                                                            | Title                                    | Status   |
| -------------------------------------------------------------- | ---------------------------------------- | -------- |
| [ADR-001](ADR-001-modular-monolith-and-monorepo.md)            | Modular Monolith and Monorepo            | Accepted |
| [ADR-002](ADR-002-database-schema-per-module.md)               | One PostgreSQL schema per module         | Accepted |
| [ADR-003](ADR-003-shared-local-postgresql.md)                  | Shared local PostgreSQL (lab)            | Accepted |
| [ADR-004](ADR-004-ai-assistant-as-application-orchestrator.md) | AI assistant as application orchestrator | Accepted |
| [ADR-005](ADR-005-atomic-shipment-dispatch.md)                 | Atomic shipment dispatch                 | Accepted |
| [ADR-006](ADR-006-cancel-open-shipment-with-order.md)          | Cancel the open shipment with its order  | Accepted |
| [ADR-007](ADR-007-autonomous-task-execution.md)                | Autonomous task execution protocol       | Rejected |
| [ADR-008](ADR-008-authenticated-carrier-tracking-events.md)    | Authenticated carrier tracking events    | Accepted |
| [ADR-009](ADR-009-user-authentication-and-authorization.md)    | User authentication and authorization    | Accepted |

## Template

```markdown
# ADR-NNN: Title

- **Status:** Proposed | Accepted | Superseded by ADR-XXX
- **Date:** YYYY-MM-DD

## Context

What forces are at play? What problem are we solving?

## Decision

What we decided, stated plainly.

## Alternatives considered

Options we rejected and why.

## Consequences

What becomes easier, what becomes harder, which risks we accept and how we mitigate them.
```
