# AI Logistics TMS

![AI Logistics TMS — planned modules (Orders, Carriers, Freight quotation, Shipments, Delivery tracking, Occurrences) and AI Operations Assistant](docs/images/thumbnail.png)

An **AI-native Transportation Management System** for e-commerce logistics operations in Brazil.

> **Status — Phase 1 (frontend completion):** the API implements the six business modules below and the
> web app has screens for all of them, plus an operational dashboard. The AI assistant is limited to a
> read-only tool registry that is not exposed; there is no AI or LLM integration in this phase. See
> [Known limitations](#known-limitations) before demonstrating it.

## Product overview

The platform manages the operational flow from order to delivery:

| Capability            | Description                                                              | In the web app                                                                                     |
| --------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| **Orders**            | E-commerce orders that need to be shipped.                               | List (status filter), details, creation, cancellation before shipping                              |
| **Carriers**          | Transportation companies, their service levels and coverage.             | List, registration, details, editing, activation                                                   |
| **Freight quotation** | Price and lead-time quotes across carriers for a given shipment.         | Request from an order, compare (ranking), select a quote                                           |
| **Shipments**         | Dispatch of orders through a selected carrier.                           | Create from a selected quote, list, details, record the dispatch, cancel before it                 |
| **Delivery tracking** | Tracking events from pickup to proof of delivery.                        | Timeline per shipment (read-only)                                                                  |
| **Occurrences**       | Operational problems: delays, failed delivery attempts, damage, returns. | List with filters, details and history; open, assign, note, resolve, close and reopen              |
| **Dashboard**         | Current workload and platform health.                                    | Waiting orders, active shipments, unresolved occurrences, today's orders, on-time rate, API health |

On top of these, an **AI Operations Assistant** will let logistics managers investigate operational
problems, analyze data, receive recommendations and execute authorized operations in natural
language.

## Demo walkthrough

With the API and web app running (see [Development setup](#development-setup)) and, optionally, the
demo data from `pnpm db:seed`, sign in at http://localhost:3000. The seed creates one account per
role, all with the password `tms-demo-password`:

| Email                  | Role       |
| ---------------------- | ---------- |
| `viewer@example.com`   | `viewer`   |
| `operator@example.com` | `operator` |
| `admin@example.com`    | `admin`    |

These accounts are for local demonstration only; the seed never runs in production. A `viewer` only
reads, an `operator` also works on orders, quotations, shipments and occurrences, and an `admin`
also manages carriers and users.

The seed only runs on an empty database. If the database already has data, or you prefer your own
account, create a user from the command line (users are never created through the API). Without
`USER_PASSWORD` the command generates a random password and prints it once:

```bash
# fixed password, convenient for local use
USER_PASSWORD='tms-demo-password' pnpm users:create \
  --email admin@example.com --name "Admin Demo" --role admin

# random password, shown only once
pnpm users:create --email operator@example.com --name "Operator" --role operator

# change it later
USER_PASSWORD='new-password' pnpm users:set-password --email admin@example.com
```

To try the API directly (or from the docs UI, with **Authorize**), sign in and send the token:

```bash
curl -s http://localhost:3333/api/v1/auth/sessions -H 'content-type: application/json' \
  -d '{"email":"operator@example.com","password":"tms-demo-password"}'
curl -s http://localhost:3333/api/v1/orders -H "authorization: Bearer <token>"
```

1. **Carriers** → register a carrier (legal name and a valid CNPJ).
2. **Orders** → **New order**: recipient, address and items.
3. On the order, **Request quotation**: the active carriers are asked for prices (mock provider) and
   the quotes are ranked.
4. **Select** a valid quote.
5. **Create shipment** from the quotation.
6. **Record dispatch** with a tracking code. This records the code; it does not contact a carrier.
7. **Tracking timeline** on the shipment. It stays empty until the carrier reports an event. There
   is no carrier integration, so play the carrier from a terminal. Events must be signed with the
   carrier's secret; issue it once (the carrier id is in the address of its carrier page):

   ```bash
   pnpm tracking:secret <carrierId>
   CARRIER_SECRET=<printed secret> pnpm tracking:send --carrier <carrierId> \
     --code <code recorded in step 6> --status "Objeto em trânsito"
   ```

   The command posts the event to the running API (`--url` to change it). Reload the timeline: the
   event is there and the shipment is in transit.

8. **Report an occurrence** from the shipment, or from a tracking event (kept as evidence).
9. On the occurrence, **Assign** an owner and **Add note**.
10. **Resolve** with an outcome and summary, then **Close** (both ask for confirmation).
11. **Dashboard**: the counts move with the steps above, and each number opens the matching list.

**Request limit.** The API accepts 100 requests per minute per address by default, and all web
users share the web server's. A dashboard load costs 3 of them (one summary per module).

## Known limitations

- **Old occurrence history is unverified.** Occurrence steps record the signed-in user. Entries
  written before sign-in existed keep the actor the client declared and show as unverified. See
  [authentication readiness](docs/architecture/authentication-authorization-readiness.md) §7.1.
- **No real carrier integration.** Quotes come from a deterministic mock provider; recording a
  dispatch does not contact the carrier; tracking events arrive only through the ingestion endpoint,
  signed with the carrier's secret (ADR-008). The web app cannot post events.
- **Dispatch is an internal demonstration step**: it stores the tracking code and marks the order as
  shipped.
- **No AI or LLM integration** in this phase, and no assistant screen.
- **Dashboard:** "today" and "last 7 days" are whole days in São Paulo time for every user, and
  on-time delivery relies on the promised date set from the quote's business days, without holidays
  ([Dashboard 001](docs/specifications/dashboard-001-operational-metrics.md)).
- There is no tracking screen across shipments; each shipment has its own timeline.
- Details of the web integration: [frontend integration §9](docs/architecture/frontend-integration.md).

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
│           ├── components/     # `ui/` (shadcn), `layout/`, shared building blocks
│           ├── features/       # One folder per module: views, forms and their logic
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
shipments, tracking events and occurrences covering the main states of each flow, and the demo
accounts. Business data goes through the API routes, so business rules apply. The seed refuses to run if carriers or orders already exist, and never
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
