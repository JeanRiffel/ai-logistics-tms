# Shipments 001 — Shipment creation and lifecycle

**Status:** implemented (first slice). **Module:** `apps/api/src/modules/shipments`. **Context:**
[bounded contexts](../domain/bounded-contexts.md) ·
[entities](../domain/entities-and-invariants.md) §6 · [workflows](../domain/operational-workflows.md) W3 ·
[Orders 001](orders-001-order-intake.md) · [Freight 001](freight-001-freight-quotation.md).

## Scope

Create the shipment from an order and the quote selected for it, keep it consistent with the
rules of its lifecycle, and record dispatch. **Out of scope:** handing the parcel to a carrier,
carrier APIs and labels, fiscal references (NF-e/CT-e), cancelling after dispatch (needs an
approval), the tracking event history (Tracking) and overdue-dispatch detection.

## Model

| Field                                       | Rules                                                                                                                                              |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `orderId`, `quotationId`, `quoteId`   | UUIDs. Other modules' data is referenced by ID only (no cross-schema key).                                                                         |
| `carrier` (`id`, `name`, service code/name) | Copied when created; the carrier name is a snapshot (trade name, else legal).                                                                      |
| `parcel`                                    | Weight and dimensions from the quotation's request snapshot.                                                                                       |
| `destination`                               | Recipient **name** and delivery address copied from the order. No document, e-mail or phone: the shipment needs less personal data than the order. |
| `agreedPriceCents`, `promisedBy`            | Price from the quote; `promisedBy` is the creation instant plus the quote's lead time in business days (Mon–Fri UTC, no holidays).                 |
| `trackingCode`                              | `null` until dispatch; 1–100 characters; unique **per carrier**.                                                                                   |
| `status`, `dispatchedAt`, `deliveredAt`     | See lifecycle. `deliveredAt` is set only on `delivered`.                                                                                           |
| `createdAt` / `updatedAt`                   | UTC instants (`timestamptz`).                                                                                                                      |

## Lifecycle

```
created ──(dispatch)──► dispatched ──► in_transit ──► out_for_delivery ──► delivered
   │                                       │                │
   └──(cancel)──► cancelled                ├────────────────┴──► returning ──► returned
                                           └──► lost
```

`delivered`, `returned`, `lost` and `cancelled` are final. Allowed moves, and nothing else:

| From               | To                                                                             | Done by                                   |
| ------------------ | ------------------------------------------------------------------------------ | ----------------------------------------- |
| `created`          | `dispatched`, `cancelled`                                                      | `POST …/dispatch`, `POST …/cancel`, order |
| `dispatched`       | `in_transit`, `out_for_delivery`, `delivered`, `returning`, `returned`, `lost` | `ShipmentsApi.advanceShipment` (Tracking) |
| `in_transit`       | `out_for_delivery`, `delivered`, `returning`, `returned`, `lost`               | same                                      |
| `out_for_delivery` | `delivered`, `returning`, `returned`                                           | same                                      |
| `returning`        | `returned`                                                                     | same                                      |

The diagram shows the usual path. Carriers do not report every step and reports can arrive late, so
after dispatch a shipment may **jump forward** to any status further along that path. Intermediate
statuses are not filled in. It never moves backwards or out of a final status, and what has no path
today still has none (`out_for_delivery` → `lost`, `returning` → `delivered`).

Any other move is refused with `422 SHIPMENT_INVALID_TRANSITION`. Cancelling a dispatched or later
shipment is **not** an ordinary transition (it needs a carrier request, a manager's approval and
an occurrence), so it is refused too until that workflow exists.

## Business rules

1. A shipment is created only from a quotation with a **selected** quote (`422 QUOTATION_NOT_SELECTED`)
   that has **not expired** (`422 QUOTE_EXPIRED`), for an order that is `ready_to_ship`
   (`422 ORDER_NOT_SHIPPABLE`).
2. An order has at most one shipment that is not final (`409 SHIPMENT_ALREADY_ACTIVE`), enforced by a
   partial unique index so two concurrent requests cannot both succeed. After cancelling, a new
   shipment can be created from a (new or the same) valid selected quote. The order is held while
   the shipment is stored
   ([ADR-006](../architecture/decisions/ADR-006-cancel-open-shipment-with-order.md)), so a request
   racing another change to the order may instead get `409 CONCURRENT_MODIFICATION` or
   `422 ORDER_NOT_READY_TO_SHIP`; nothing is stored.
3. Carrier, service, price and promised date equal the quote's and never change.
4. Dispatch requires a tracking code, unique per carrier (`409 TRACKING_CODE_ALREADY_USED`).
5. Only a shipment whose order is still `ready_to_ship` can be dispatched (`422
ORDER_NOT_SHIPPABLE`), e.g. not after the order was cancelled; the shipment stays `created`.
   Dispatching records the fact and tells Orders the order shipped (`OrdersApi.markShipped`) in
   one database transaction
   ([ADR-005](../architecture/decisions/ADR-005-atomic-shipment-dispatch.md)): both are stored or
   neither is, so a failed dispatch can be sent again. If the order changes while the dispatch is
   writing, the answer is `409 CONCURRENT_MODIFICATION` or `422 ORDER_NOT_READY_TO_SHIP` and the
   shipment stays `created`.
6. Carrier progress carries the time the carrier says it happened (`occurredAt`). `deliveredAt` is
   that time; `updatedAt` stays the platform's clock. Timestamps are monotonic: a report dated before
   `dispatchedAt` (the moment dispatch was recorded here) is refused with
   `SHIPMENT_EVENT_BEFORE_DISPATCH` and the shipment does not change.
7. Cancelling a `created` shipment leaves the order `ready_to_ship`; nothing is sent to Orders.
8. Cancelling the order cancels its `created` shipment in the same transaction
   (`ShipmentsApi.cancelForOrder`): both are stored or neither is.

## HTTP API (`/api/v1`, OpenAPI tag `Shipments`)

| Method and path                 | Purpose                                                                                       | Success | Errors                                                                                                                                                            |
| ------------------------------- | --------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /shipments`               | Create from `{ quotationId }`                                                                 | `201`   | `400`, `404`, `409 SHIPMENT_ALREADY_ACTIVE` / `CONCURRENT_MODIFICATION`, `422` (rules 1, 2)                                                                       |
| `GET /shipments`                | List, newest first                                                                            | `200`   | `400`                                                                                                                                                             |
| `GET /shipments/summary`        | Counts by status, and deliveries in `[from, to)` with how many were at or before `promisedBy` | `200`   | `400`                                                                                                                                                             |
| `GET /shipments/{id}`           | Get one                                                                                       | `200`   | `400`, `404 NOT_FOUND`                                                                                                                                            |
| `POST /shipments/{id}/dispatch` | Record dispatch (`{ trackingCode }`)                                                          | `200`   | `400`, `404`, `409 TRACKING_CODE_ALREADY_USED` / `CONCURRENT_MODIFICATION`, `422 SHIPMENT_INVALID_TRANSITION` / `ORDER_NOT_SHIPPABLE` / `ORDER_NOT_READY_TO_SHIP` |
| `POST /shipments/{id}/cancel`   | Cancel before dispatch (body `{}`)                                                            | `200`   | `400`, `404`, `422 SHIPMENT_INVALID_TRANSITION`                                                                                                                   |

`GET /shipments` takes `orderId`, `status`, `limit` (1–100, default 50) and `offset`.

## Contracts with other modules

- **Orders** (consumed): `OrdersApi.findOrder`, `OrdersApi.holdForShipment`,
  `OrdersApi.markShipped`.
- **Orders** (provided): `ShipmentsApi.cancelForOrder(orderId, tx)`, connected to the Orders
  cancellation by the module registry.
- **Freight** (consumed): the new `FreightApi.findQuotation(id)` returns a copy: order id, status,
  parcel snapshot and the selected quote (`null` if none). Freight never learns about shipments.
- **Carriers** (consumed): `CarriersApi.findCarrier` for the carrier name snapshot. An inactive
  carrier does not block a shipment from a quote that was valid when selected.
- **Tracking** (provided): `ShipmentsApi.findShipment(id)` and
  `ShipmentsApi.advanceShipment(id, to)`; Tracking reports progress, Shipments validates it.

## Open questions

- Approval flow and carrier request for cancelling after dispatch (workflows Q-approvals, W5).
- NF-e/CT-e references and the dispatch exception for carriers without tracking codes (Q4).
