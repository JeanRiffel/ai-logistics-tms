# ADR-003: Use the shared local PostgreSQL from backend-engineering-lab

- **Status:** Accepted
- **Date:** 2026-11-29

## Context

The repository originally shipped its own `docker-compose.yml` with a dedicated PostgreSQL 17
container (host port 5433). The developer already runs a single, shared PostgreSQL instance as part
of [backend-engineering-lab](https://github.com/JeanRiffel/backend-engineering-lab) (container
`postgres`, port 5432), whose goal is to provide one instance of each infrastructure component for
all local projects. A second PostgreSQL per project duplicates resources and fragments local data.

## Decision

For local development this repository does **not** own a PostgreSQL container. It uses the shared
lab instance and owns only a dedicated `tms` role and `tms` database inside it, created by the
idempotent `infrastructure/postgres/provision.sh` (`pnpm db:provision`). The application connects
with `DATABASE_URL=postgres://tms:tms@localhost:5432/tms` and never uses the lab's `admin` account.

The lab is an external dependency. This repository does not modify it, and its network exposure
(port binding, credentials) is governed there, not here.

## Alternatives considered

- **Dedicated Compose PostgreSQL per project (previous setup):** self-contained, but duplicates the
  instance the developer already runs and contradicts the single-instance goal.
- **Use the lab's `admin` superuser and default database:** simpler, but gives the application
  superuser rights and mixes its tables with other projects' data.
- **Attach this project's Compose file to the lab's `backend_lab` network:** unnecessary while the
  API runs on the host; revisit if the API is containerised.

## Consequences

- Local setup requires the lab to be running; `provision.sh` fails with a clear message otherwise.
- Database isolation is by role and database, so the schema-per-module rule
  ([ADR-002](ADR-002-database-schema-per-module.md)) is unchanged.
- CI cannot rely on the lab. Persistence integration tests in CI will need their own PostgreSQL
  service container when the first persisted module lands.
- Port exposure of the shared instance is outside this repository's control.
