# Architecture

> Status: living document. Significant decisions are recorded as ADRs in [`decisions/`](decisions/).

## 1. Goals and constraints

The AI Logistics TMS manages the order-to-delivery flow of e-commerce logistics operations in Brazil:
orders, carriers, freight quotations, shipments, delivery tracking and logistics occurrences. An AI
Operations Assistant will sit on top of these capabilities.

Architectural drivers:

| Driver                       | Implication                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------ |
| Rich, evolving domain        | Explicit bounded contexts; business rules isolated from frameworks (DDD, Clean/Hexagonal). |
| Small team, fast iteration   | One deployable, one database, one repository. No distributed-systems tax up front.         |
| AI assistant over the domain | Use cases must be callable from HTTP **and** from AI tools with the same authorization.    |
| Future scaling               | Module boundaries strong enough to extract a service later without a rewrite.              |

## 2. System overview

```
┌────────────────────┐        HTTP/JSON         ┌──────────────────────────────────────────┐
│  apps/web          │  ───────────────────────▶│  apps/api  (Fastify modular monolith)    │
│  Next.js App Router│   @tms/api-client        │                                          │
│  (Server Comps.)   │   (typed, validated)     │   modules/  orders · carriers · freight  │
└────────────────────┘                          │             shipments · tracking ·       │
                                                │             occurrences · ai-assistant   │
          ┌──────────────────────┐              │   shared/   config · db · http · errors  │
          │ packages/shared      │◀── contracts ┤                                          │
          │ (Zod HTTP contracts) │              └──────────────────┬───────────────────────┘
          └──────────────────────┘                                 │ Drizzle ORM
                                                                   ▼
                                                           ┌──────────────┐
                                                           │ PostgreSQL   │
                                                           └──────────────┘
```

## 3. Monorepo

A single pnpm workspace orchestrated by Turborepo (see
[ADR-001](decisions/ADR-001-modular-monolith-and-monorepo.md)).

| Workspace             | Responsibility                                                                    |
| --------------------- | --------------------------------------------------------------------------------- |
| `apps/api`            | Backend. The only place where business logic lives.                               |
| `apps/web`            | Frontend. Talks to the backend only through `@tms/api-client`.                    |
| `packages/shared`     | HTTP **contracts** (Zod schemas + inferred types): the wire format, nothing more. |
| `packages/api-client` | Typed `fetch` client that validates responses against the contracts.              |
| `packages/config`     | Shared TypeScript and ESLint presets.                                             |

**Dependency direction** (enforced by `package.json` dependencies):

```
apps/web ──▶ @tms/api-client ──▶ @tms/shared
apps/web ──────────────────────▶ @tms/shared   (contract schemas and types)
apps/api ──────────────────────▶ @tms/shared
(all)    ──▶ @tms/config (dev only)
```

`apps/web` never imports from `apps/api`, and no package imports from an app.

**What belongs in `@tms/shared`:** request/response schemas, error envelope, error codes — things that
must be identical on both sides of the wire. **What does not:** domain entities, value objects,
repository types, or anything that would let the frontend depend on backend internals. Contracts are
deliberately allowed to diverge from the domain model.

**Internal packages are compiled** (`tsc` → `dist/`) rather than consumed as raw TypeScript. This
keeps the API runnable with plain `node` in production, gives each package a real public surface
(`exports`), and lets Turborepo cache builds. Turborepo's `dependsOn: ["^build"]` builds packages
before their consumers for every task, and `pnpm dev` runs packages in `tsc --watch`.

## 4. Backend: Modular Monolith

### 4.1 Layout

```
apps/api/src/
├── main.ts              # Composition root: load config, create infrastructure, build app, listen
├── app.ts               # buildApp(deps): Fastify instance, cross-cutting plugins, modules
├── app-dependencies.ts  # AppDependencies: what the composition root injects (bootstrap-level type)
├── modules/
│   ├── index.ts         # Module registry — the only file that knows every module
│   ├── health/          # Operational module; reference implementation of the layout below
│   ├── identity/        # Users and sessions (ADR-009)
│   ├── carriers/        # First business module; reference for persisted modules
│   ├── orders/          # Order intake and lifecycle; exposes OrdersApi to Freight/Shipments
│   ├── freight/         # Quotations; carrier pricing behind a provider port (mock adapter first)
│   ├── shipments/       # Shipment creation and lifecycle; exposes ShipmentsApi to Tracking
│   ├── tracking/        # Carrier event ingestion and shipment timeline; exposes TrackingApi
│   ├── occurrences/     # Operational problems: lifecycle, assignment, history; exposes OccurrencesApi
│   └── <module>/        # orders, freight, shipments, tracking, occurrences, ai-assistant
├── shared/              # Technical cross-cutting concerns only — no business logic
│   ├── config/          # Zod-validated environment → typed AppConfig
│   ├── database/        # Connection pool and schema-agnostic Drizzle client
│   ├── errors/          # Transport-agnostic ApplicationError hierarchy
│   ├── http/            # Error handler, OpenAPI, request id, Fastify types
│   ├── lifecycle/       # Graceful shutdown
│   └── logging/         # Pino logger options
└── testing/             # Test composition root (buildTestApp, buildSignedInTestApp); excluded from the build
```

Bootstrap-level files (`main.ts`, `app.ts`, `app-dependencies.ts`, `testing/`) sit at the `src/`
root. They may depend on modules and shared; `modules/` and `shared/` never depend on `app.ts`.

### 4.2 Inside a module

Each business module is a bounded context with the same four layers:

```
modules/shipments/
├── domain/            # Entities, value objects, domain events, domain errors, repository ports.
│                      #   Pure TypeScript. No Fastify, no Drizzle, no Zod-from-HTTP.
├── application/       # Use cases (commands / queries). Orchestrate the domain through ports.
├── infrastructure/    # Adapters implementing ports: Drizzle repositories, carrier APIs, ...
│   └── persistence/shipments.schema.ts   # Tables owned by this module
├── http/              # Fastify routes: validate → call use case → map result to contract
└── index.ts           # Module plugin: wires adapters into use cases; the module's public API
```

**Dependency rule:** `http → application → domain` and `infrastructure → application/domain`. The
domain depends on nothing. Controllers contain no business logic — they translate HTTP to a use case
call and back (see `modules/health/http/health.routes.ts`).

Use cases are plain functions or classes with explicit dependencies, created in the module's
`index.ts`. There is no DI container: the composition is small, explicit and type-checked. This also
means the future AI Assistant can invoke the **same** use cases as the HTTP layer, as tools, without
going through HTTP. Its design is in [ai-assistant-architecture.md](ai-assistant-architecture.md)
([ADR-004](decisions/ADR-004-ai-assistant-as-application-orchestrator.md)).

### 4.3 Module boundaries

1. A module may import another module **only through its `index.ts`** public API — never its
   internals.
2. Each module owns its tables, in its own PostgreSQL schema (`pgSchema('shipments')`). Other
   modules reference them by ID — no cross-schema foreign keys or joins — and read their data
   through the owning module's public API. A module's `index.ts` never re-exports its tables. See
   [ADR-002](decisions/ADR-002-database-schema-per-module.md).
3. Cross-module workflows use explicit application-level calls today and in-process domain events
   once a real need appears. A transaction spanning modules needs its own ADR: today shipment
   dispatch ([ADR-005](decisions/ADR-005-atomic-shipment-dispatch.md)), and shipment creation and
   order cancellation ([ADR-006](decisions/ADR-006-cancel-open-shipment-with-order.md)).
4. `shared/` never imports from `modules/`.
5. `domain/` is pure TypeScript: no Fastify, Drizzle, postgres.js, Zod or `@tms/shared`.

**Enforcement** (`pnpm lint`, configured in `apps/api/eslint.config.js`):

| Rule                                 | Enforces                                                                                                 |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `architecture/module-boundaries`     | 1 (deep imports into another module), 2 (re-exporting persistence from `index.ts`), 4 (shared → modules) |
| `no-restricted-imports` on `domain/` | 5                                                                                                        |

`architecture/module-boundaries` is a ~100-line local rule (`apps/api/eslint/module-boundaries.js`,
with tests) that resolves relative and absolute import paths, which plain string patterns cannot do
reliably. It covers `import`, `export … from`, `import()`, `import type`, `import('…')` type queries
and `import x = require()`. The project defines **no path aliases** (no tsconfig `paths`, no
`package.json` `imports`; resolution is NodeNext), so aliases cannot bypass the rule today — adding
one requires teaching the rule to resolve it first. It
was preferred over a dependency-analysis tool for its simplicity. Not enforced by lint: layer
direction inside a module (e.g. `domain` importing `infrastructure`) — covered by review for now.

### 4.4 Cross-cutting concerns

| Concern            | Implementation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Configuration      | `shared/config/env.ts` validates `process.env` with Zod once at startup and fails fast with a readable error. Nothing else reads `process.env`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Request validation | `fastify-type-provider-zod`: route schemas are Zod schemas, which give runtime validation, static types and OpenAPI from one definition. A global `preValidation` hook (`shared/http/reject-unstorable-text.ts`) answers `400` to text PostgreSQL cannot hold (NUL, lone surrogates) in any body or query string. A global `onRequest` hook (`shared/http/require-json-content-type.ts`) answers `415` `UNSUPPORTED_MEDIA_TYPE` to a `POST`, `PUT`, `PATCH` or `DELETE` that is not `content-type: application/json`, so browsers cannot send writes cross-site without a CORS preflight; body-less writes take `{}`. Numbers and dates are bounded to what storage and responses can represent. |
| Error handling     | Domain/application code throws `ApplicationError` subclasses with a transport-agnostic `kind`. `shared/http/error-handler.ts` maps kinds to HTTP statuses and renders the `ApiErrorResponse` envelope from `@tms/shared`. Unexpected errors are logged and returned as a generic `500`.                                                                                                                                                                                                                                                                                                                                                                                                          |
| Logging            | Fastify's Pino logger: JSON in production, pretty in development, sensitive headers redacted. Each request gets an id (incoming `x-request-id` reused when well-formed), echoed in the response and in error bodies. Database errors are sanitized for every log call (`shared/logging/database-errors.ts`): query parameters and PostgreSQL's free text (message, detail, hint, context) are never logged, because they can hold personal data; the error type, SQLSTATE, constraint and table names, the statement with placeholders and the stack are kept. Hence statements must pass values as parameters, never inline them in the SQL text.                                               |
| API documentation  | `@fastify/swagger` generates OpenAPI 3.1 from route schemas; Swagger UI at `/docs`, JSON at `/docs/json`. Enabled by default outside production; production requires an explicit `OPENAPI_ENABLED=true`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Rate limiting      | `@fastify/rate-limit` (`shared/http/rate-limit.ts`) applies a per-client limit to every route (default 100 requests / 60 s, `RATE_LIMIT_*`), answering `429` `RATE_LIMITED` in the error envelope with `Retry-After`. Counters are in memory: per API instance, reset on restart — a multi-instance deployment needs a shared store (not in scope yet). Clients are keyed by `request.ip`; `TRUST_PROXY` (default `false`; a hop count or trusted proxy IPs/CIDRs, never a blanket `true`) controls which `X-Forwarded-For` hops are trusted. `/health` is exempt (`config: { rateLimit: false }`) so probes are never throttled.                                                                |
| Health             | `GET /health` probes the database with a timeout; `200 ok` or `503 degraded`. Public and unauthenticated, so in production it omits `version` and `uptimeSeconds` (fingerprinting); probes only need the status.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Persistence        | Drizzle ORM over `postgres.js`. One shared, schema-agnostic client; each module defines its tables in its own PostgreSQL schema (`modules/<m>/infrastructure/persistence/<m>.schema.ts`), discovered by `drizzle-kit` via glob. Migrations are generated into `apps/api/drizzle/` (ADR-002).                                                                                                                                                                                                                                                                                                                                                                                                     |
| Lifecycle          | SIGINT/SIGTERM close the HTTP server, then the connection pool, with a timeout.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

**Concurrent changes.** Every table whose rows are updated has a `version` column (optimistic
concurrency). A repository's `save` updates only the version it read and otherwise throws
`ConcurrentModificationError`, answered as `409 CONCURRENT_MODIFICATION`: the caller reads again and
decides again. Nothing is locked. Two internal paths handle the conflict themselves: carrier-reported
progress is retried by Shipments (its event is already stored), and refusing a selection on an
expired quotation reads it again and refuses according to what is stored. This protects a single record; it does not make a workflow across
modules atomic, and it does not detect that a person acted on a screen that was already stale (the
version is not part of the API). New updatable tables must follow the same rule.

### 4.5 HTTP conventions

- Business endpoints are versioned under `/api/v1`; operational endpoints (`/health`, `/docs`) are not.
- Errors always use `{ error: { code, message, details?, requestId } }`. Clients branch on `code`.
- A validation detail about a field the client sent names it by its request location
  (`body.<field>`, `querystring.<field>`), whether the route schema, a use case or an entity found
  it, so a client can show it next to that field. Use cases and entities write the `body.` prefix
  themselves. Checks on data the client did not send (copied from a quotation, or reported by a
  freight provider) keep the entity's own path.
- Status mapping: `validation → 400`, `unauthorized → 401`, `forbidden → 403`, `not_found → 404`,
  `conflict → 409`, `business_rule → 422`.
- UUIDs are accepted in any letter case and normalized to lowercase while parsing: contracts use
  `UuidSchema` from `@tms/shared`, never `z.uuid()` directly. Responses are always lowercase.

## 5. Frontend

- Next.js App Router with React Server Components by default; client components only for
  interactivity (e.g. the active-route sidebar).
- Reads happen in Server Components and writes in Server Actions, both through `getApiClient()` in
  `src/lib/api/server.ts` (a `server-only` module using the private `API_URL`), so the backend
  address is never sent to the browser. Patterns for data, errors, forms, filters and pagination are
  in [frontend-integration.md](frontend-integration.md).
- Server-side configuration is read only in `src/lib/config/env.ts` (`loadServerEnv`). `API_URL` is
  required in production and defaults to `http://localhost:3333` elsewhere. It is validated lazily on
  the first API call, not at import, because `next build` imports server modules with
  `NODE_ENV=production` and the build must not depend on runtime configuration. Callers resolve the
  client outside the `try/catch` that handles API failures, so a misconfiguration fails the request
  instead of rendering as "API unreachable".
- UI built from shadcn/ui components (copied into `src/components/ui`) on Tailwind CSS v4.
- Every response carries the security headers built in `src/config/security-headers.ts`: a static
  Content Security Policy (`frame-ancestors 'none'`, everything from `'self'`), `nosniff`,
  `Referrer-Policy`, `Permissions-Policy` and, in production only, HSTS and
  `upgrade-insecure-requests`. The policy has no nonces so pages stay prerenderable, which requires
  `'unsafe-inline'` for the scripts and styles Next.js inlines; `'unsafe-eval'` is development only.
  A new external origin (CDN, analytics, browser-side API calls) must be added to the policy.
- The `(app)` route group holds the application shell; feature routes (`/orders`, `/shipments`, ...)
  are added as modules ship, with their UI and logic in `src/features/<module>/`. `/orders`
  (list, details, creation) and `/carriers` (list, registration) are the references.

## 6. Configuration and environments

| File             | Consumer | Contents                                                                      |
| ---------------- | -------- | ----------------------------------------------------------------------------- |
| `/apps/api/.env` | API      | Application: `DATABASE_URL`, port, logging, CORS, rate limit, trusted proxies |
| `/apps/web/.env` | Next.js  | `API_URL`                                                                     |

Each has a committed `.env.example`. The API has no default for `NODE_ENV` and refuses to start
without it, because production-safe behavior (such as disabled API docs) depends on it; every
deployment must set `NODE_ENV=production`.

The API requires a session on every route outside a short public list
([Identity 001](../specifications/identity-001-users-and-sessions.md)): a `preParsing` hook in
`shared/http/authentication.ts`, given `authenticate(token)` by the module registry. Permissions are
checked in the application layer: the hook puts a `CallerContext` on the request, routes pass it
on, and every use case and public module operation calls `requirePermission`
(`shared/application/authorization.ts`). `HOST` defaults to `127.0.0.1` in every environment, so exposing the API is a
deliberate choice (containers must set `HOST=0.0.0.0`).

One endpoint is authenticated: tracking ingestion is signed per carrier
([ADR-008](decisions/ADR-008-authenticated-carrier-tracking-events.md)). Carriers owns the secrets
(encrypted with `TRACKING_SECRET_KEY`); Tracking checks each request through `CarriersApi`.

In production the API also refuses to start unless the database connection is encrypted, through
`DATABASE_SSL=require|verify-full` or `sslmode` in `DATABASE_URL`. `require` does not verify the
server certificate, so `verify-full` is recommended. Migrations (`drizzle-kit`) read only the URL. PostgreSQL is not owned by this repository: local development
uses the single shared instance from
[backend-engineering-lab](https://github.com/JeanRiffel/backend-engineering-lab), where
`pnpm db:provision` creates this project's dedicated `tms` role and database.

## 7. Testing strategy

- **Unit tests** (Vitest) for domain and application code — no I/O.
- **HTTP tests** with `app.inject()` against `buildApp()` with substituted dependencies — fast, no
  network, exercise validation, serialization and error handling for real.
- **Architecture rule tests**: the boundary lint rule has its own `RuleTester` suite
  (`apps/api/eslint/module-boundaries.test.js`).
- **Integration tests** against a real PostgreSQL for persistence adapters
  (`*.integration.test.ts`, e.g. the Carriers, Orders, Freight and Shipments repositories). They apply the committed migrations to the
  database in `TEST_DATABASE_URL` (once, in a Vitest `globalSetup`, so parallel files do not race) — an empty throwaway database, never the development one — and are
  skipped when it is unset locally. In CI a missing `TEST_DATABASE_URL` fails the run. Locally:
  `docker run --rm -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=test -p 127.0.0.1:55432:5432 postgres:17-alpine`
  and `TEST_DATABASE_URL=postgres://test:test@127.0.0.1:55432/test pnpm --filter @tms/api test`.
- **Module HTTP tests** swap the persistence adapter for an in-memory one through
  `AppDependencies.adapterOverrides`, so routes are tested without a database.

## 8. Continuous integration

`.github/workflows/ci.yml` runs on pushes to `main` and on pull requests: `pnpm install
--frozen-lockfile`, then `lint`, `typecheck`, `test`, `build`, and a migration consistency check —
`drizzle-kit check` plus regenerating migrations, which must produce no changes (a schema edit without
a committed migration fails the build). The job also starts a throwaway PostgreSQL service and sets `TEST_DATABASE_URL` so the persistence
integration tests run.

All changes reach `main` through pull requests from short-lived branches; direct commits and pushes to
`main` are rejected locally by the versioned hooks in `.githooks/` (enabled via the root `prepare`
script). See [CONTRIBUTING.md](../../CONTRIBUTING.md).

## 9. Planned evolution

- Authentication and authorization (needed by the AI Assistant's "authorized operations"). Requirements
  and pre-exposure conditions are in
  [authentication-authorization-readiness.md](authentication-authorization-readiness.md).
- Lint enforcement of layer direction inside modules, if review proves insufficient.
- Generating `@tms/api-client` from the OpenAPI document once the API surface grows.
- Transactional outbox and domain events for cross-module workflows.
- Container images for `api` and `web`.
