# PostgreSQL init scripts

Scripts placed here (`*.sql`, `*.sql.gz`, `*.sh`) run in alphabetical order the first time the
`postgres-data` volume is initialized. Use them only for cluster-level setup (extensions, extra
databases, roles). Application schema belongs in Drizzle migrations.

Currently empty on purpose.
