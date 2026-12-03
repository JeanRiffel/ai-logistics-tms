# ADR-006: Cancel the open shipment with its order

- **Status:** Accepted
- **Date:** 2026-12-03
- **Related:** [ADR-002](ADR-002-database-schema-per-module.md),
  [ADR-005](ADR-005-atomic-shipment-dispatch.md),
  [workflows](../../domain/operational-workflows.md) W1,
  [Orders 001](../../specifications/orders-001-order-intake.md),
  [Shipments 001](../../specifications/shipments-001-shipment-lifecycle.md)

## Context

Cancelling an order left its `created` shipment open until someone cancelled it separately. The
domain allows an order to be cancelled while no shipment was dispatched (workflow W1), so the open
shipment has to follow the order.

Two constraints shape how:

- Shipments depends on Orders. Orders must not depend on Shipments.
- A shipment created at the same moment as the cancellation must not be left behind. Checking the
  order's status before inserting the shipment is not enough.

## Decision

**Cancelling an order cancels its open shipment in the same transaction.** This is the second
exception to the eventual-consistency default, after ADR-005.

1. Orders declares what it needs, an `onCancel(orderId, tx)` handler. The module registry connects
   it to `ShipmentsApi.cancelForOrder`. Orders knows nothing about Shipments.
2. Cancellation writes the order, then runs the handler, in one transaction. If the shipment cannot
   be cancelled, the order is not cancelled either.
3. Creating a shipment first calls `OrdersApi.holdForShipment(orderId, tx)` in the transaction that
   inserts it. Orders checks the order is still `ready_to_ship` and writes it unchanged, which locks
   the row and bumps its `version`. A concurrent cancellation therefore either sees the new shipment
   or fails and can be repeated.
4. **Lock order: the order before the shipment.** Anything that writes both in one transaction
   follows it. Dispatch (ADR-005) therefore holds the order before saving the shipment; otherwise a
   cancellation and a dispatch can deadlock.

Each module still writes only its own tables. No schema change or migration is needed.

## Alternatives considered

| Alternative                                                   | Why not                                                                                                                                                                           |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Refuse to cancel an order with an open shipment               | Contradicts W1 and makes the operator do two steps. It still needs the handler (to ask Shipments) and the hold (for the race), so it is not simpler.                              |
| Cancel the shipment afterwards, with an in-process event      | A failure leaves exactly the state being fixed, with nothing to repeat: the order is already cancelled. Needs an outbox to be reliable.                                           |
| Move order cancellation into Shipments                        | Keeps the dependency direction, but gives an order's lifecycle to another module.                                                                                                 |
| `SELECT … FOR UPDATE` on the order instead of writing it back | Locks without bumping the version, so a cancellation that already read the order would not notice the new shipment. It would also need to lock first and read the shipment after. |

## Consequences

### Positive

- A cancelled order cannot keep an open shipment, including under concurrent requests.
- The operator cancels once.

### Negative / trade-offs

- Orders and Shipments are more tightly coupled at the database level. Extracting either one means
  replacing both transactions with a saga or an outbox.
- Creating or dispatching a shipment now changes the order's `version`, so a concurrent request on
  the same order can get `409 CONCURRENT_MODIFICATION` and must be repeated.
- The handler is a single function, not an event publisher. A second module that must react to
  cancellation is the moment to introduce one
  ([bounded contexts](../../domain/bounded-contexts.md) §5).
- The registry must wire the handler. It is a required option of the Orders module, so leaving it
  out does not compile.

### Not covered

- Quotations of a cancelled order are left as they are; they cannot become shipments.
- Rows already inconsistent are not repaired. The project has no production data.
