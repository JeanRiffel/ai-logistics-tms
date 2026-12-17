# Modules

One folder per bounded context. See [docs/architecture/architecture.md](../../../../docs/architecture/architecture.md)
§4 for the full rationale and [ADR-002](../../../../docs/architecture/decisions/ADR-002-database-schema-per-module.md)
for persistence.

```
<module>/
├── domain/           # Entities, value objects, domain errors, repository ports. Pure TypeScript.
├── application/      # Use cases. Depend on domain + ports only.
├── infrastructure/   # Adapters: Drizzle repositories, external APIs.
│   └── persistence/<module>.schema.ts   # pgSchema('<module>') + the module's tables
├── http/             # Fastify routes. Validate, call a use case, map to the @tms/shared contract.
└── index.ts          # Module plugin: wiring + public API. The only file other modules may import.
```

Persistence file shape:

```ts
import { pgSchema, text, uuid } from 'drizzle-orm/pg-core';

export const carriersSchema = pgSchema('carriers');

export const carriers = carriersSchema.table('carriers', {
  id: uuid().primaryKey().defaultRandom(),
  legalName: text().notNull(), // column: legal_name (snake_case casing is global)
});
```

Adding a module:

1. Create the folder with the layers it actually needs (start small — not every module needs every
   layer on day one).
2. Define HTTP contracts in `packages/shared` if clients consume them. IDs use `UuidSchema` (any letter case, parsed to
   lowercase).
3. Put tables in `infrastructure/persistence/<module>.schema.ts` under the module's own `pgSchema`,
   then run `pnpm db:generate` and commit the migration. drizzle-kit discovers the file by path.
4. Register the module plugin in `modules/index.ts` under the `/api/v1` prefix.

Authorization: every use case and every operation of a public API takes a `CallerContext` first and
starts with `requirePermission`; a module calling another passes its caller on.

Boundaries are enforced by `pnpm lint` (`architecture/module-boundaries` and `no-restricted-imports`
on `domain/`).

`health/` is an operational module and the smallest reference implementation of this layout.
`carriers/` is the first business module and the reference for persisted modules: domain entity and
value object, use cases as factories, a Drizzle adapter behind a repository port, thin routes, and a
public `CarriersApi` in `index.ts` for other modules (carriers are referenced by ID, never by table). `orders/` follows the same layout and
exposes `OrdersApi` (`findOrder`, `markShipped`). `shipments/` exposes `ShipmentsApi` (`findShipment`, `advanceShipment`, `findShipmentByTrackingCode`), which `tracking/` uses to resolve and advance shipments. `tracking/` exposes `TrackingApi` (`findEvent`, `listShipmentTimeline`) and `occurrences/` exposes `OccurrencesApi` (`findOccurrence`, `openOccurrence`, `listOccurrences`). `ai-assistant/` consumes those public APIs only; today it holds just the tool registry (domain, application, tools, an in-memory audit adapter, no HTTP).
