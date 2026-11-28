# ADR-002: One PostgreSQL schema per module

- **Status:** Accepted
- **Date:** 2026-11-28
- **Related:** [ADR-001](ADR-001-modular-monolith-and-monorepo.md)

## Context

ADR-001 chose a modular monolith with a single PostgreSQL database. Its main risk is boundary
erosion, and the database is where erosion is cheapest and hardest to undo: once module A joins
module B's tables or holds a foreign key into them, the modules can no longer change or be extracted
independently.

The initial foundation made this easy to do by accident:

- `shared/database/schema.ts` was meant to re-export every module's tables, so `shared/` would depend
  on `modules/` — inverting our own dependency rule.
- The Drizzle client was typed with that aggregate (`PostgresJsDatabase<typeof schema>`), so any code
  holding `db` had typed access to every table in the system.

No business tables exist yet, so changing the approach now costs nothing.

## Decision

1. **Each business module owns a PostgreSQL schema named after the module**, declared with Drizzle's
   `pgSchema()` in `modules/<module>/infrastructure/persistence/<module>.schema.ts`. All of the
   module's tables, enums and sequences live in it (e.g. `shipments.shipments`,
   `shipments.tracking_events`). Nothing business-related goes into `public`.
2. **No central schema aggregate.** drizzle-kit discovers module schemas by convention:
   `schema: './src/modules/*/infrastructure/persistence/*.schema.ts'`.
3. **The shared connection is schema-agnostic.** `shared/database` exposes a `Database` typed as
   plain `PostgresJsDatabase`; it knows no tables. Modules query their own tables with Drizzle's SQL
   query builder (`db.select().from(shipments)`), importing the table objects from their own
   persistence folder.
4. **No cross-module table access.** Other modules reference rows by ID only — no cross-schema foreign
   keys, no joins across schemas — and obtain data through the owning module's public API
   (`modules/<module>/index.ts`). This is enforced by the `architecture/module-boundaries` lint rule:
   a module's persistence folder cannot be imported from another module, and `index.ts` may not
   re-export it.
5. **One migration history.** Migrations for all modules are generated into a single
   `apps/api/drizzle/` folder and applied in order. Bookkeeping lives in the `drizzle` schema.

## Alternatives considered

| Alternative                                           | Why not                                                                                                                                                                                  |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Single `public` schema with table-name prefixes       | Ownership is a naming convention only; nothing in the database or tooling makes it visible. Collisions and "just one join" creep are likely.                                             |
| Central schema aggregate (the previous setup)         | Forces `shared/` to depend on every module and gives every module typed access to every table.                                                                                           |
| One database per module                               | Real isolation, but loses local transactions across modules, multiplies connection pools and operations. Premature for a monolith (see ADR-001).                                         |
| Schema per module **plus** a database role per module | Would make isolation a database-level guarantee. Adds role and grant management to every migration and multiple connection pools. Deferred: revisit if lint + review prove insufficient. |
| Per-module migration folders                          | drizzle-kit has no first-class support for several migration histories in one database; ordering across modules would become our problem.                                                |

## Consequences

### Positive

- Ownership is explicit in code (folder), tooling (lint) and the database (`\dn` lists one schema per
  module).
- Extracting a module later means moving one schema, with no foreign keys pointing into it.
- `shared/` no longer depends on `modules/`; the dependency graph matches the architecture.
- drizzle-kit generates `CREATE SCHEMA` and schema-qualified tables automatically.

### Negative / trade-offs

- **No referential integrity across modules.** A shipment cannot have a database FK to an order.
  Consistency across modules is an application concern (validate through the other module's API,
  react to its events). Foreign keys _inside_ a module are still expected.
- **No cross-module joins.** Read models that combine data from several modules (dashboards, the AI
  assistant's analysis) need composition in the application layer or dedicated read projections.
- **Drizzle's relational query API (`db.query.*`) is unavailable on the shared client**, because it
  requires the schema at client construction. Modules use the SQL-like query builder. If a module
  needs the relational API, it can build its own client typed with only its tables over the same
  connection — to be added when a real need appears.
- **Isolation is enforced by lint and review, not by the database.** The application uses one
  database role that can read every schema.
- **Single migration stream.** Concurrent branches touching different modules can produce conflicting
  migration numbers; resolve by regenerating on rebase. `drizzle-kit check` in CI detects
  inconsistencies.
- **drizzle-kit `generate` fails when no schema file exists.** Until the first module defines a
  table, `pnpm db:generate` reports "No schema files found"; CI skips generation in that case.
