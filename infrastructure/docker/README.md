# Docker infrastructure

Infrastructure-level assets used by the root `docker-compose.yml`.

| Path             | Purpose                                                                                                                          |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `postgres/init/` | `*.sql` / `*.sh` scripts run by the official PostgreSQL image **only when the data volume is first created**. Mounted read-only. |

## Configuration boundary

- **Infrastructure configuration** (container credentials, host ports) is read by Docker Compose
  from the root `.env` file (see `.env.example`). Every variable has a safe local default.
- **Application configuration** (e.g. `DATABASE_URL`) lives in `apps/api/.env` and is validated by
  the API at startup. The API never reads `POSTGRES_*` variables.

Schema changes are **not** made through init scripts — they are owned by Drizzle migrations in
`apps/api/drizzle/`.

## Common commands

```bash
pnpm infra:up      # start PostgreSQL and wait until it is healthy
pnpm infra:logs    # follow container logs
pnpm infra:down    # stop containers (data volume is preserved)
docker compose down -v   # stop and DELETE the data volume
```
