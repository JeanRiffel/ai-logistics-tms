import { defineConfig } from 'drizzle-kit';

// drizzle-kit runs outside the application, so load apps/api/.env explicitly when present.
try {
  process.loadEnvFile();
} catch {
  // No .env file: rely on the process environment.
}

// Only commands that talk to the database (migrate, studio, push) need it; `generate` and
// `check` work offline, which is what CI relies on.
const databaseUrl = process.env.DATABASE_URL;

export default defineConfig({
  dialect: 'postgresql',
  // Each module owns its tables, in its own PostgreSQL schema (ADR-002). There is no central
  // aggregate: drizzle-kit discovers every module's schema file by convention.
  schema: './src/modules/*/infrastructure/persistence/*.schema.ts',
  out: './drizzle',
  casing: 'snake_case',
  ...(databaseUrl && { dbCredentials: { url: databaseUrl } }),
  // Migration bookkeeping lives in its own `drizzle` schema, away from business tables.
  migrations: { schema: 'drizzle', table: '__drizzle_migrations' },
  strict: true,
  verbose: true,
});
