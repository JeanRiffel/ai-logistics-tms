# ADR-005: Atomic shipment dispatch across Shipments and Orders

- **Status:** Accepted
- **Date:** 2026-12-03
- **Related:** [ADR-001](ADR-001-modular-monolith-and-monorepo.md),
  [ADR-002](ADR-002-database-schema-per-module.md),
  [Shipments 001](../../specifications/shipments-001-shipment-lifecycle.md),
  [Orders 001](../../specifications/orders-001-order-intake.md)

## Context

Dispatching a shipment changes two modules: the shipment becomes `dispatched` and its order becomes
`shipped`. Today Shipments checks that the order is `ready_to_ship`, saves the shipment and then
calls `OrdersApi.markShipped`, as two independent writes. Reproduced against PostgreSQL:

- Cancelling the order while dispatching left a `dispatched` shipment with a `cancelled` order in 15
  of 15 tries: the cancellation lands between the check and `markShipped`.
- When `markShipped` failed, dispatch answered `500`, the shipment stayed `dispatched` and the order
  `ready_to_ship`. A retry answers `422 SHIPMENT_INVALID_TRANSITION`, so no API call repairs it.
- A concurrent change to the order makes dispatch answer `409` although the shipment was already
  saved.

Forces:

- Both modules live in one process and one PostgreSQL database (ADR-001). ADR-002 keeps one database
  partly to keep local transactions across modules available.
- Modules may not touch each other's tables; they talk through `index.ts` (ADR-002).
- Cross-context consistency is eventual by default, and one use case writes to two schemas in one
  transaction only when an ADR justifies it
  ([bounded contexts](../../domain/bounded-contexts.md) §5).
- Dispatch has no external side effect today: no carrier is called. Everything it does is in the
  database, and it has an invariant a person can break by acting at the same moment.

## Decision

**Dispatch writes the shipment and the order in one database transaction.** This is an exception to
the eventual-consistency default, for this use case only.

1. Each module still writes only its own tables, through its own repository. Shipments asks Orders
   through `OrdersApi.markShipped`; it never sees an order table.
2. Shipments depends on a small port that runs a function inside a transaction and hands it an
   opaque transaction context. The context is passed explicitly to `shipments.save` and
   `OrdersApi.markShipped`. Domain code does not see it; only persistence adapters interpret it.
3. Inside the transaction, `markShipped` reads the order again and saves it with its `version`
   check. Of a concurrent cancellation and dispatch exactly one commits.
4. Any failure rolls both writes back. The shipment stays `created`, so the same dispatch request
   can simply be sent again.

No schema change or migration is needed.

## Alternatives considered

| Alternative                              | Why not                                                                                                                                                                                                                                                                     |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mark the order shipped first             | Closes the cancellation race, but a later failure to save the shipment (for example `TRACKING_CODE_ALREADY_USED`) leaves a `shipped` order with a `created` shipment. `shipped` is final, so it needs a new reservation state or a compensating "unship", plus a migration. |
| Make the retry idempotent                | A repeated dispatch would finish `markShipped`. Repairs a failure only if someone retries, and does nothing about the cancellation race.                                                                                                                                    |
| Transactional outbox in Shipments        | Delivers `markShipped` reliably, but the order can still be cancelled before the message is processed, so it needs the reservation or compensation above, and a worker to run. Right tool once there is an external or asynchronous consumer.                               |
| Merge Orders and Shipments in one module | Removes the problem by removing a boundary that exists for good reasons.                                                                                                                                                                                                    |

## Consequences

### Positive

- The two states cannot diverge through dispatch, including on a crash between the writes.
- No new order status, background worker or reconciliation job.
- A failed dispatch is recovered with the same API call.

### Negative / trade-offs

- **Shipments and Orders are coupled at the database level for this operation.** Extracting either
  into its own service or database means replacing the transaction with a saga or an outbox, in a
  new ADR.
- The transaction context appears in two signatures that cross a module boundary
  (`OrdersApi.markShipped` and the repositories behind it).
- In-memory test adapters cannot show a rollback, so atomicity and the race are covered by
  integration tests against PostgreSQL.
- This does not set a general rule. Another cross-module transaction needs its own justification.
- When dispatch starts calling a carrier, that call must stay outside the transaction, and the
  design has to be revisited.

### Not covered

- Cancelling an order still leaves its `created` shipment open, and creating a shipment can still
  race with that cancellation. Dispatch refuses such a shipment. Both belong to the follow-up on
  open shipments of cancelled orders.
- Rows already inconsistent are not repaired. The project has no production data.
