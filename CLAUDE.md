# CLAUDE.md

Working agreement for AI-assisted development in this repository. Keep it short; details live in
the linked docs — read them before structural changes.

- Architecture: [docs/architecture/architecture.md](docs/architecture/architecture.md)
- Decisions: [ADR-001 Modular monolith + monorepo](docs/architecture/decisions/ADR-001-modular-monolith-and-monorepo.md),
  [ADR-002 Schema per module](docs/architecture/decisions/ADR-002-database-schema-per-module.md),
  [ADR-003 Shared local PostgreSQL](docs/architecture/decisions/ADR-003-shared-local-postgresql.md),
  [ADR-004 AI assistant as orchestrator](docs/architecture/decisions/ADR-004-ai-assistant-as-application-orchestrator.md),
  [ADR-005 Atomic shipment dispatch](docs/architecture/decisions/ADR-005-atomic-shipment-dispatch.md),
  [ADR-006 Cancel open shipment with order](docs/architecture/decisions/ADR-006-cancel-open-shipment-with-order.md),
  [ADR-007 Autonomous task execution (rejected)](docs/architecture/decisions/ADR-007-autonomous-task-execution.md)
- Frontend data, errors, forms and lists:
  [docs/architecture/frontend-integration.md](docs/architecture/frontend-integration.md)
- AI assistant design: [docs/architecture/ai-assistant-architecture.md](docs/architecture/ai-assistant-architecture.md)
- Module conventions: [apps/api/src/modules/README.md](apps/api/src/modules/README.md)
- Session handoff between agents: [docs/engineering/session-handoff-protocol.md](docs/engineering/session-handoff-protocol.md)

## Product

AI-native Transportation Management System for e-commerce logistics in Brazil. Planned modules:
Orders, Carriers, Freight (quotations), Shipments, Tracking, Occurrences, and an AI Operations
Assistant that investigates problems and executes **authorized** operations through the same use
cases as the HTTP API. Status: foundation plus the Carriers, Orders, Freight (quotation), Shipments, Tracking and Occurrences modules, users and sessions (ADR-009: sign-in required, permissions by role), web screens for each and an operational dashboard, plus the AI assistant's tool registry (read-only tools, not exposed); the assistant itself is not built yet. Business terms may
be Brazilian (NF-e, CT-e, CEP, CNPJ); code and docs are in English.

## Architecture in one paragraph

Modular monolith (`apps/api`, Fastify) + independent Next.js frontend (`apps/web`) in a pnpm +
Turborepo monorepo. Each business module is a bounded context with `domain` → `application` →
`infrastructure` / `http` layers (DDD, Clean/Hexagonal). The web app talks to the API only via
`@tms/api-client`; HTTP contracts (Zod schemas) live in `@tms/shared`. PostgreSQL via Drizzle,
one PostgreSQL schema per module.

## Repository map

```
apps/api/src/main.ts            composition root (only place that creates infrastructure)
apps/api/src/app.ts             buildApp(deps); app-dependencies.ts holds AppDependencies
apps/api/src/modules/<m>/       business modules; modules/index.ts is the registry
apps/api/src/shared/            technical cross-cutting code (config, database, http, errors, logging)
apps/api/src/testing/           buildTestApp / buildSignedInTestApp / createFakeDatabase
apps/api/eslint/                local architecture lint rule
apps/api/drizzle/               generated migrations (never edit by hand once committed)
apps/web/src/                   Next.js App Router; lib/api/server.ts = API client instance
packages/shared                 HTTP contracts only
packages/api-client             typed client
packages/config                 tsconfig + ESLint presets
.claude/                        handoff skill and session-start reminder
```

## Module boundaries (lint-enforced — do not disable rules to get around them)

1. Import another module **only via `modules/<m>/index.ts`**. Never reach into its internals.
2. A module's tables live in `modules/<m>/infrastructure/persistence/<m>.schema.ts` under
   `pgSchema('<m>')`. Never import another module's tables, never re-export your own from `index.ts`,
   no cross-schema foreign keys or joins. Reference other modules' data by ID.
3. `shared/` never imports `modules/`. If shared code seems to need a module, the dependency is
   inverted — fix the design.
4. `domain/` is pure TypeScript: no `fastify`, `drizzle-orm`, `postgres`, `zod`, `@tms/shared`.
   Need I/O? Define a port in the domain/application layer, implement it in `infrastructure/`.
5. `@tms/shared` holds wire contracts only — never domain entities or value objects.

## Coding conventions

- Inspect the existing code before changing it: find how a similar case is already solved and follow
  that pattern.
- TypeScript strict, ESM. Relative imports in `apps/api` and packages use the `.js` extension.
- Validate all input at the edge with Zod route schemas; never read `process.env` outside
  `shared/config/env.ts`.
- Routes are thin: parse → call a use case → map to the contract. No business logic in `http/`.
- Every use case and public module operation takes the `CallerContext` first and starts with
  `requirePermission`; routes pass `callerOf(request)`.
- Throw `ApplicationError` subclasses (`NotFoundError`, `ConflictError`,
  `BusinessRuleViolationError`, with a specific `code` when useful). Never build HTTP error responses
  in modules — `shared/http/error-handler.ts` does that.
- Explicit dependency injection through function/constructor parameters, wired in the module's
  `index.ts`. No DI container, no service locator, no generic base repositories.
- Business endpoints go under `/api/v1`. Every new route declares request and response schemas
  (they generate OpenAPI).
- Prefer the simplest design that respects the boundaries. Do not add abstractions, packages or
  layers "for later"; extract shared building blocks only when a second module needs them.
- Updatable records carry a `version`; repository `save` checks it and throws
  `ConcurrentModificationError` (see architecture §4.4).
- Money in BRL is stored as integer centavos. Timestamps are `timestamptz`, handled as UTC.
- Frontend: reads in Server Components, writes in Server Actions, API errors turned into text only by
  `toApiFailure`; module code in `src/features/<m>/`. Server Components by default, `'use client'` only for interactivity; shadcn/ui
  components in `src/components/ui` (use `@/lib/utils` for `cn`).

## Testing expectations

- Every use case and domain rule gets unit tests (Vitest, no I/O).
- Every route needs a session unless listed in `shared/http/authentication.ts`; add it to the
  permission table in `apps/api/src/authorization.test.ts`, and each use case to its module's
  `*-authorization.test.ts`.
- Every route gets an HTTP test via `app.inject()` (`buildSignedInTestApp()` for the whole app), covering success,
  validation failure and the relevant error mappings.
- Persistence adapters get integration tests against real PostgreSQL (`*.integration.test.ts`,
  database from `TEST_DATABASE_URL`, skipped locally when unset, mandatory in CI). Module HTTP tests
  use an in-memory adapter via `AppDependencies.adapterOverrides`. See `docs/architecture/architecture.md` §7.
- Tests are colocated as `*.test.ts`. Do not weaken or delete tests to make a change pass.

## Commands (from the repository root)

```bash
pnpm dev | build | test | lint | typecheck     # all workspaces via Turborepo
pnpm format                                    # Prettier
pnpm db:provision                              # create tms role/database in the shared lab PostgreSQL
pnpm db:generate                               # migration from module schema changes (commit it)
pnpm db:migrate                                # apply migrations
pnpm db:seed                                   # demo data into an empty database (apps/api/src/seed)
pnpm users:create --email … --name … --role …  # users are created from the command line only
pnpm --filter @tms/api test:watch              # single workspace
```

Before declaring work done: `pnpm lint && pnpm typecheck && pnpm test && pnpm build` must pass.
Schema changes must include the generated migration — CI fails otherwise. `db:generate` errors with
"No schema files found" until the first module defines a table; that is expected.

## Documentation requirements

- All permanent documentation is in English.
- Significant or hard-to-reverse decisions get an ADR in `docs/architecture/decisions/` (use the
  template in its README) and an entry in its index.
- Update `docs/architecture/architecture.md` when structure, boundaries or cross-cutting behavior
  change. Feature specs go in `docs/specifications/`, domain models/glossary in `docs/domain/`.
- Keep this file current when conventions change; keep it concise.

## Session handoff (see [protocol](docs/engineering/session-handoff-protocol.md))

`HANDOFF.md` (repository root) is the transferable state of the work in flight, written by the previous
session (any agent). It is a **local, temporary snapshot: Git-ignored, never committed**; it exists only
in the working copy where the previous session ran. If it is absent, there is no handoff to read — start
from the repository, the task and the user. Structure: [HANDOFF_TEMPLATE.md](HANDOFF_TEMPLATE.md). Applies to substantial
work; skip it for trivial one-off tasks.

- **Start (continuing existing work):** read HANDOFF.md, then run `git branch --show-current` and
  `git status`. Check its claims against the repository (branch, latest commit, files, diff).
  Do not trust it blindly: the repository wins; report differences to the user and re-run the
  validations you rely on. If it concerns another task than the one requested, ask first.
- **During:** follow existing decisions (ADRs, specs, handoff). Update HANDOFF.md at milestones
  (feature slice done, decision taken, blocker found). Never put session notes in permanent docs;
  lasting decisions go to an ADR.
- **End (substantial work):** overwrite HANDOFF.md from the template: real Git state, completed and
  incomplete work, validation with exact commands and outcomes (`not run` when not run — never claim
  a pass you did not execute), exact next steps. Tag claims `[verified]`, `[assumed]`,
  `[needs human]`. No secrets, no conversation history.
- Writing a handoff does **not** authorize committing, pushing, merging or opening a pull request.
  Never force-add `HANDOFF.md` (`git add -f`).

## No autonomous execution

- Do not add scripts, hooks, CI steps or scheduled tasks that start AI sessions, call paid AI
  services or keep an agent working. Work is started and followed by the user.
- Why: [ADR-007](docs/architecture/decisions/ADR-007-autonomous-task-execution.md).

## Git (mandatory — see [CONTRIBUTING.md](CONTRIBUTING.md))

- **Never change `main` directly.** Every change — code, docs, config, however small — goes on a
  branch (`<type>/<short-kebab-description>`, e.g. `feat/orders-create-order`) and reaches `main`
  only through a pull request with green CI.
- Before the first file change of a task, run `git branch --show-current`; if it is `main`, create
  the task's branch first (`git switch -c <type>/<name>`).
- `.githooks/` (enabled by `pnpm install`) rejects commits on `main` and pushes to `main`. Never
  bypass it with `--no-verify`, and never force-push to `main`.
- Do not commit, push or open pull requests unless asked; never merge a pull request unless asked.
  Conventional Commit messages. Never commit `.env` files.
