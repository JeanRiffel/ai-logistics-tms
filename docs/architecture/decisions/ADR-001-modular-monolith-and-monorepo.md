# ADR-001: Modular Monolith and Monorepo

- **Status:** Accepted
- **Date:** 2026-11-28

## Context

We are building an AI-native Transportation Management System for e-commerce logistics in Brazil.
The domain covers several cohesive but interrelated areas (orders, carriers, freight quotation,
shipments, tracking and occurrences) plus an AI Operations Assistant that must read across all of
them and execute authorized operations.

Forces at play:

- The domain is still being discovered. Boundaries between contexts will move as we learn.
- The team is small. Operational overhead (deployments, networking, observability, data
  consistency across services) directly reduces delivery speed.
- Many workflows span several areas (e.g. quoting freight for an order, then creating a shipment),
  and they benefit from local transactions.
- The AI Assistant needs consistent, authorized access to use cases across the whole domain.
- The project should demonstrate enterprise-grade architecture: explicit boundaries, DDD,
  Clean/Hexagonal Architecture, and a credible path to scale.
- Backend, frontend and their shared contracts evolve together, often in the same change.

## Decision

### 1. The backend is a Modular Monolith

- A single deployable Fastify application (`apps/api`) and a single PostgreSQL database.
- The code is split into **business modules**, one per bounded context, under `src/modules/`.
- Each module follows a layered, hexagonal structure (`domain`, `application`, `infrastructure`,
  `http`) and exposes a public API through its `index.ts`.
- Modules communicate only through those public APIs (and, later, in-process domain events). They do
  not reach into each other's internals or tables.
- Each module owns its persistence; cross-module references are by ID.
- Technical cross-cutting concerns live in `src/shared/`, which contains no business logic.

### 2. The repository is a pnpm + Turborepo Monorepo

- `apps/` contains independently runnable applications (`api`, `web`).
- `packages/` contains a minimal set of shared libraries: HTTP contracts (`shared`), a typed API
  client (`api-client`) and development configuration (`config`).
- pnpm workspaces manage dependencies (strict, non-hoisted `node_modules`, version catalog).
- Turborepo orchestrates `dev`, `build`, `test`, `lint` and `typecheck` across workspaces, with task
  ordering and caching.
- The frontend depends on the backend only through `@tms/api-client` and the contracts in
  `@tms/shared`, never on backend source.

## Alternatives considered

| Alternative                       | Why not (now)                                                                                                                                                                |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Microservices**                 | Premature: boundaries are not yet stable, and we would pay for distributed transactions, service discovery, network failures and per-service ops before getting any benefit. |
| **Traditional layered monolith**  | Organizes code by technical layer (controllers/services/repositories) across the whole app; boundaries erode and extraction later becomes a rewrite.                         |
| **Polyrepo**                      | Contract changes would need coordinated releases across repositories; harder to keep frontend, client and API in sync.                                                       |
| **Nx** instead of Turborepo       | More powerful (generators, module boundary rules) but heavier and more opinionated than needed for two apps and three packages.                                              |
| **npm/Yarn workspaces** over pnpm | pnpm's strict dependency isolation catches undeclared dependencies, and its catalog keeps versions aligned.                                                                  |

## Consequences

### Positive

- One process to run, debug, deploy and observe; local transactions across modules when needed.
- Refactoring module boundaries is a code change, not a migration between services.
- Modules are prepared for extraction: once a module needs independent scaling or deployment, its
  public API becomes a network API and its tables move with it.
- The AI Assistant can call the same application use cases in-process, under the same authorization
  rules.
- Atomic commits across API, contracts, client and UI; a single CI pipeline with cached tasks.

### Negative / risks

- **Boundary erosion:** nothing in a monolith physically prevents one module from importing another's
  internals. Mitigation: documented rules now; automated lint enforcement once there are two or more
  business modules; code review.
- **Shared database coupling:** a single database makes cross-module joins tempting. Mitigation:
  per-module table ownership (planned: one PostgreSQL schema per module), references by ID.
- **Scaling granularity:** the whole API scales as one unit. Acceptable for the expected load;
  revisit per module if needed.
- **Monorepo tooling:** contributors need pnpm and an understanding of Turborepo's task graph. Builds
  of internal packages must run before their consumers (handled by `dependsOn: ["^build"]`).

## Revisit when

- A module has significantly different scaling, availability or release-cadence needs.
- A separate team takes ownership of a module.
- Build or test times in the monorepo become a bottleneck despite caching.
