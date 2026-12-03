# Freight 001 — Freight quotation

**Status:** implemented (MVP profile, mock provider). **Module:** `apps/api/src/modules/freight`.
**Context:** [bounded contexts](../domain/bounded-contexts.md) ·
[entities](../domain/entities-and-invariants.md) §5 · [workflows](../domain/operational-workflows.md) W2 ·
[Orders 001](orders-001-order-intake.md).

## Scope

Request freight prices for a `ready_to_ship` order from every active carrier, record each answer
(or failure), compare the quotes and select one. **Out of scope:** real carrier integrations,
carrier services/coverage/limits in the Carriers module, approval of expensive quotes (open
question Q1 of the workflows), and creating the shipment from the selected quote (Shipments).

## Model

A **quotation** is one request for one order; a **quote** is one carrier service's answer.

| Field (quotation)         | Rules                                                                                                    |
| ------------------------- | -------------------------------------------------------------------------------------------------------- |
| `id`, `orderId`           | UUIDs. The order is referenced by ID only (no cross-schema foreign key).                                 |
| `request` (snapshot)      | `destinationCep`, `weightGrams`, `lengthMm`, `widthMm`, `heightMm`, `declaredValueCents`.                |
| `quotes`                  | See below. Immutable once recorded.                                                                      |
| `status`                  | `quoted`, `no_quote`, `selected`, `expired` (`requested` is resolved in the same step and never stored). |
| `selectedQuoteId`         | Set once.                                                                                                |
| `createdAt` / `updatedAt` | UTC instants (`timestamptz`).                                                                            |

| Field (quote)                                      | Rules                                                                   |
| -------------------------------------------------- | ----------------------------------------------------------------------- |
| `id`, `carrierId`, `serviceCode`, `serviceName`    | Identify the carrier service. Provider-wide failures use service `all`. |
| `priceCents`, `leadTimeBusinessDays`, `validUntil` | Price ≥ 0 (free shipping is valid), lead time > 0, validity set.        |
| `failure` (`code`, `message`)                      | Present **instead of** price, lead time and validity — never both.      |

**Parcel snapshot.** All items are shipped as one parcel: weight is the sum of `quantity × weight`,
length and width are those of the largest item, height stacks `quantity × height`. Order data is
read once, at request time; selecting a quote later checks only the order's status (rule 4).

A parcel over 30 t, or over 20 000 mm on any side, is not quoted (`422 PARCEL_TOO_LARGE`): no
carrier is asked and nothing is stored. A quoted price over 2147483647 centavos is refused too.

## Lifecycle

```
(request) ──► quoted ──(select)──► selected
     │           └──(every valid quote past validUntil)──► expired
     └──(no valid quote)──► no_quote
```

A quote is valid while the current instant is before its `validUntil`. A `quoted` quotation with no
valid quote left is `expired`, and everything that reports a status says so: both `GET`s (including
the `status` filter and `total`) and `FreightApi.findQuotation`. **Reads never write**, so such a
quotation may still be stored as `quoted`. Expiry is persisted only when a selection is attempted on
it, which is then refused. If another request changes the quotation at that moment, the selection is
refused according to what is stored. `updatedAt` of an expired quotation is the instant it expired
(the latest `validUntil`). A `selected` quotation does not expire.

## Business rules

1. Only a `ready_to_ship` order can be quoted (`422 ORDER_NOT_QUOTABLE`). Requesting again creates
   a new quotation (requote); older quotations stay as history.
2. Only **active** carriers are asked. Zero active carriers yields `no_quote`.
3. A carrier that fails, times out (`providerTimeoutMs`, default 5 s) or throws never fails the
   request: it becomes failed quotes (`PROVIDER_TIMEOUT`, `PROVIDER_ERROR`, or the provider's own
   code such as `CARRIER_UNAVAILABLE`). Unexpected error messages are never exposed.
4. Select a quote once (`409 QUOTATION_ALREADY_SELECTED`), only a valid one: not a failed quote
   (`422 QUOTE_NOT_SELECTABLE`), not from a `no_quote` quotation (`422 QUOTATION_HAS_NO_QUOTES`),
   not past its validity (`422 QUOTE_EXPIRED`). The order must still be `ready_to_ship`
   (`422 ORDER_NOT_QUOTABLE`, nothing stored). The order is checked, not locked: one that changes at
   the same moment is still stopped when the shipment is created
   ([ADR-006](../architecture/decisions/ADR-006-cancel-open-shipment-with-order.md)). A selected
   quote is frozen, and stays selected if its order is cancelled afterwards.
5. Ranking (`rankBy`): `cheapest` (price, then lead time), `fastest` (lead time, then price),
   `balanced` (price and lead time each relative to the best offer, equally weighted). Failed
   quotes follow the ranked ones, unranked. Ties break by quote ID, so results are stable.

## Provider contract

`CarrierQuoteProvider.quote({ carrierId, request, now }, signal)` returns one `ServiceOffer` per
service — a price/lead time/validity, or a `failure` — or throws `QuoteProviderError(code, message)`
when the carrier cannot be asked at all. The first adapter is a deterministic mock: price from the
first CEP digit (distance zone), billable weight (greater of real and cubic, 6000 cm³/kg) and a
per-carrier factor; `standard` and `express` (1.6× price, half the lead time), valid for 24 hours.
Triggers for failure paths: CEP `98…` → carrier unavailable, CEP `99…` → no coverage, declared
value above R$ 10.000,00 → express refused. Real adapters implement the same port.

## HTTP API (`/api/v1`, OpenAPI tag `Freight`)

| Method and path                | Purpose                        | Success | Errors                                                                         |
| ------------------------------ | ------------------------------ | ------- | ------------------------------------------------------------------------------ |
| `POST /quotations`             | Quote an order (`{ orderId }`) | `201`   | `400`, `404 NOT_FOUND`, `422 ORDER_NOT_QUOTABLE` / `PARCEL_TOO_LARGE`          |
| `GET /quotations`              | List, newest first             | `200`   | `400`                                                                          |
| `GET /quotations/{id}?rankBy=` | Get one with ranked quotes     | `200`   | `400`, `404 NOT_FOUND`                                                         |
| `POST /quotations/{id}/select` | Select a quote (`{ quoteId }`) | `200`   | `400`, `404`, `409 QUOTATION_ALREADY_SELECTED`, `422 QUOTE_EXPIRED` and others |

`GET /quotations` takes `orderId`, `status`, `limit` (1–100, default 50) and `offset`.

## Dependencies on other modules

Through their public APIs only: `OrdersApi.findOrder` and the new `CarriersApi.listActiveCarriers`
(every active carrier, ordered by legal name).

## Open questions

- Which services, coverage and limits belong in the Carriers module so providers stop inventing them?
- Should an order automatically be requoted when its quotation expires?
- Approval threshold for expensive quotes (Q1).
