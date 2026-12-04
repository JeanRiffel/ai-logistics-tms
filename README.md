# AI Logistics TMS

![AI Logistics TMS — planned modules (Orders, Carriers, Freight quotation, Shipments, Delivery tracking, Occurrences) and AI Operations Assistant](docs/images/thumbnail.png)

An **AI-native Transportation Management System** for e-commerce logistics operations in Brazil.

> **Status:** the API implements the six business modules below. The web app has the dashboard shell, order
> screens (list, details and creation) and a first carriers screen (list and registration); no other
> module screens or live metrics yet, and the AI assistant is limited to a read-only tool registry that is
> not exposed.

## Product overview

The platform manages the operational flow from order to delivery:

| Capability            | Description                                                              |
| --------------------- | ------------------------------------------------------------------------ |
| **Orders**            | E-commerce orders that need to be shipped.                               |
| **Carriers**          | Transportation companies, their service levels and coverage.             |
| **Freight quotation** | Price and lead-time quotes across carriers for a given shipment.         |
| **Shipments**         | Dispatch of orders through a selected carrier.                           |
| **Delivery tracking** | Tracking events from pickup to proof of delivery.                        |
| **Occurrences**       | Operational problems: delays, failed delivery attempts, damage, returns. |

On top of these, an **AI Operations Assistant** will let logistics managers investigate operational
problems, analyze data, receive recommendations and execute authorized operations in natural
language.

## Architecture decisions

| Decision                                   | Summary                                                                                                     |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| **Modular Monolith**                       | One deployable API split into business modules (bounded contexts) with explicit public APIs.                |
| **DDD + Clean / Hexagonal Architecture**   | Each module has `domain`, `application`, `infrastructure` and `http` layers; the domain depends on nothing. |
| **Monorepo** (pnpm workspaces + Turborepo) | Apps and shared packages evolve together with atomic changes and a cached task pipeline.                    |
| **Contract-first HTTP**                    | Zod schemas in `@tms/shared` drive validation, TypeScript types, OpenAPI and the typed client.              |
| **Schema per module**                      | Each module owns its tables in its own PostgreSQL schema; no cross-module table access.                     |
| **Enforced boundaries**                    | ESLint rejects deep cross-module imports, shared → modules imports and framework imports in `domain/`.      |

Read more:

- [Architecture overview](docs/architecture/architecture.md)
- [Frontend–API integration](docs/architecture/frontend-integration.md)
- [ADR-001: Modular Monolith and Monorepo](docs/architecture/decisions/ADR-001-modular-monolith-and-monorepo.md)
- [ADR-002: One PostgreSQL schema per module](docs/architecture/decisions/ADR-002-database-schema-per-module.md)
- [CLAUDE.md](CLAUDE.md) — working agreement for AI-assisted development

## Technology stack

| Area     | Technology                                                               |
| -------- | ------------------------------------------------------------------------ |
| Backend  | Node.js 22, TypeScript, Fastify 5, Zod 4, Drizzle ORM, postgres.js, Pino |
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui |
| Database | PostgreSQL 17                                                            |
| API docs | OpenAPI 3.1 (generated from route schemas), Swagger UI                   |
| Testing  | Vitest                                                                   |
| Tooling  | pnpm 10, Turborepo, ESLint 9, Prettier                                   |

## Repository structure

```
ai-logistics-tms/
├── .github/workflows/ci.yml    # CI: lint, typecheck, test, build, migration consistency
├── apps/
│   ├── api/                    # Fastify backend (modular monolith)
│   │   ├── drizzle/            # Generated SQL migrations (all modules, one history)
│   │   ├── eslint/             # Local architecture lint rule (module boundaries) + tests
│   │   └── src/
│   │       ├── modules/        # Business modules (bounded contexts), plus `health`
│   │       ├── shared/         # Cross-cutting technical code: config, database, http, errors, logging
│   │       ├── testing/        # Test composition root (buildTestApp)
│   │       ├── app.ts          # Builds the Fastify app from injected dependencies
│   │       ├── app-dependencies.ts  # Dependencies injected by the composition root
│   │       └── main.ts         # Composition root and process entry point
│   └── web/                    # Next.js frontend
│       └── src/
│           ├── app/            # App Router routes; `(app)` holds the application shell
│           ├── components/     # `ui/` (shadcn), `layout/`, feature components
│           └── lib/            # API client instance, utilities
├── packages/
│   ├── shared/                 # HTTP contracts (Zod schemas + types) shared by API and clients
│   ├── api-client/             # Typed, response-validating client for the API
│   └── config/                 # Shared tsconfig and ESLint presets
├── docs/
│   ├── architecture/           # Architecture overview and ADRs
│   ├── business/               # Product and business context
│   ├── domain/                 # DDD artifacts: glossary, context map, aggregates
│   └── specifications/         # Feature specifications
├── infrastructure/postgres/    # Provisioning script for the shared local PostgreSQL
├── CLAUDE.md                   # Conventions for AI-assisted development
├── package.json                # Root scripts
├── pnpm-workspace.yaml         # Workspaces and dependency version catalog
└── turbo.json                  # Task pipeline
```

Deviations from the initially proposed structure:

- `apps/api/src/shared/` is split into `config`, `database`, `errors`, `http`, `lifecycle` and
  `logging` so each cross-cutting concern has one obvious home.
- Bootstrap-level code (`app.ts`, `app-dependencies.ts`, `testing/`) sits at the `src/` root, so
  neither `modules/` nor `shared/` depends on the composition root.
- `apps/api/drizzle/` holds migrations next to the app that owns the schema.
- `infrastructure/postgres/provision.sh` creates the `tms` role and database inside the shared local
  PostgreSQL (see "Development setup").
- `docs/architecture/decisions/` holds ADRs, as requested, with an index and template.

## Development setup

### Prerequisites

- Node.js **22.12+** (see `.nvmrc`)
- pnpm **10** — `corepack enable` installs the version pinned in `package.json`
- Docker, with the [backend-engineering-lab](https://github.com/JeanRiffel/backend-engineering-lab)
  PostgreSQL running (container `postgres`, port 5432) — this project does not ship its own database

### First run

```bash
corepack enable
pnpm install                            # also enables the git hooks in .githooks/

# Environment files (defaults work out of the box)
cp apps/api/.env.example apps/api/.env  # API
cp apps/web/.env.example apps/web/.env  # web

pnpm db:provision   # create the tms role and database in the shared PostgreSQL
pnpm db:migrate      # apply database migrations
pnpm build           # build the shared packages and apps (the seed needs the packages)
pnpm db:seed         # optional: load fictitious demo data into an empty database
pnpm dev             # start API, web and package watchers
```

| Service       | URL                             |
| ------------- | ------------------------------- |
| Web app       | http://localhost:3000           |
| API           | http://localhost:3333           |
| Health check  | http://localhost:3333/health    |
| API docs (UI) | http://localhost:3333/docs      |
| OpenAPI JSON  | http://localhost:3333/docs/json |

PostgreSQL comes from the shared lab instance on `localhost:5432` (start it from that repository,
e.g. `docker compose up -d postgres` in its `compose/` directory). `pnpm db:provision` is idempotent and
creates a dedicated `tms` role and `tms` database there, so the lab's `admin` account is never used by
the application. Override the defaults with `LAB_POSTGRES_CONTAINER`, `LAB_POSTGRES_ADMIN_USER`,
`TMS_DB_USER`, `TMS_DB_PASSWORD` and `TMS_DB_NAME` (keep `DATABASE_URL` in `apps/api/.env` in sync).
For local development only.

`pnpm db:seed` (code in `apps/api/src/seed/`) creates fictitious carriers, orders, quotations,
shipments, tracking events and occurrences covering the main states of each flow. It goes through the
API routes, so business rules apply, refuses to run if carriers or orders already exist, and never
runs with `NODE_ENV=production`. It imports the built shared packages, so run
`pnpm build` (or `pnpm dev`) before it.

## Running the applications

### Contributing

Every change is made on a branch and merged into `main` through a pull request — direct commits or
pushes to `main` are not allowed (enforced locally by `.githooks/`). See
[CONTRIBUTING.md](CONTRIBUTING.md).

### Root commands

| Command             | What it does                                            |
| ------------------- | ------------------------------------------------------- |
| `pnpm dev`          | Run every app and package in watch mode                 |
| `pnpm build`        | Build all packages and apps (in dependency order)       |
| `pnpm test`         | Run all test suites (Vitest)                            |
| `pnpm lint`         | Lint every workspace (ESLint)                           |
| `pnpm typecheck`    | Type-check every workspace (`tsc --noEmit`)             |
| `pnpm format`       | Format the repository with Prettier                     |
| `pnpm db:provision` | Create the `tms` role/database in the shared PostgreSQL |
| `pnpm db:generate`  | Generate a migration from schema changes                |
| `pnpm db:migrate`   | Apply pending migrations                                |
| `pnpm db:seed`      | Load demo data (empty database only)                    |
| `pnpm db:studio`    | Open Drizzle Studio                                     |

### Running a single workspace

```bash
pnpm --filter @tms/api dev
pnpm --filter @tms/web dev
pnpm --filter @tms/api test:watch
```

### Production build

```bash
pnpm build
pnpm --filter @tms/api start   # node dist/main.js
pnpm --filter @tms/web start   # next start
```

## Configuration

| File            | Used by | Purpose                                                                            |
| --------------- | ------- | ---------------------------------------------------------------------------------- |
| `apps/api/.env` | API     | `DATABASE_URL`, server, logging, CORS, OpenAPI toggle, rate limit, trusted proxies |
| `apps/web/.env` | Next.js | `API_URL` (server-side only)                                                       |

The API validates its environment at startup and exits with a descriptive message if anything is
missing or invalid.

The web app requires `API_URL` in production: if it is missing or not an http(s) URL, the first
server-side API call fails with a `ConfigError` explaining what to set (no silent fallback). In
development it defaults to `http://localhost:3333` when unset. The value is read at runtime, so
`pnpm build` does not need it.
