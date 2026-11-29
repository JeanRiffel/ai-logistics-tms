#!/usr/bin/env bash
# Provisions the TMS role and database inside the shared PostgreSQL instance of the
# backend-engineering-lab (https://github.com/JeanRiffel/backend-engineering-lab).
# Local development only. Idempotent: safe to run repeatedly.
#
# The lab instance is the single PostgreSQL for all local projects; this project owns only the
# `tms` role and `tms` database inside it. Override defaults through environment variables.
set -euo pipefail

CONTAINER="${LAB_POSTGRES_CONTAINER:-postgres}"
ADMIN_USER="${LAB_POSTGRES_ADMIN_USER:-admin}"
TMS_USER="${TMS_DB_USER:-tms}"
TMS_PASSWORD="${TMS_DB_PASSWORD:-tms}"
TMS_DB="${TMS_DB_NAME:-tms}"

if ! docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null | grep -q true; then
  echo "Container '$CONTAINER' is not running." >&2
  echo "Start the lab first: docker compose -f <backend-engineering-lab>/compose/docker-compose.yml up -d postgres" >&2
  exit 1
fi

psql_admin() {
  docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -U "$ADMIN_USER" -d postgres "$@"
}

# Role and database names are interpolated as identifiers, so restrict them.
for value in "$TMS_USER" "$TMS_DB"; do
  [[ "$value" =~ ^[a-z_][a-z0-9_]*$ ]] || { echo "Invalid identifier: $value" >&2; exit 1; }
done

psql_admin -v user="$TMS_USER" -v password="$TMS_PASSWORD" -v db="$TMS_DB" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'user', :'password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'user') \gexec
SELECT format('CREATE DATABASE %I OWNER %I', :'db', :'user')
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'db') \gexec
SQL

echo "Ready: postgres://$TMS_USER:***@localhost:5432/$TMS_DB (container '$CONTAINER')"
