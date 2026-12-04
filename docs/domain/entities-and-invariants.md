# Core entities and business invariants

> **Status:** draft for the first implementation slice, derived from the
> [bounded contexts](bounded-contexts.md) and validated against the
> [operational workflows](operational-workflows.md) (section 8). It names concepts and rules, not
> classes or tables. Orders, Carriers, Freight and Shipments are detailed; Tracking, Occurrences
> and the AI Assistant are sketched until their turn comes. Add a building block only when a use
> case needs it.

## 1. Modeling conventions

- **Identity:** every entity has an opaque, system-generated `id` (UUID). External references
  (order number, tracking code, CNPJ) are separate attributes with their own uniqueness rules.
- **Aggregate:** a consistency boundary loaded and saved as a unit; one aggregate per transaction.
  Other aggregates and contexts are referenced **by ID only**.
- **Value objects** are immutable, compared by value and validated on creation. Invalid values
  cannot be constructed.
- **Per-context models:** the same real-world thing is modeled separately in each context
  (section 6); nothing here is a shared class.
- **Pure domain:** invariants live in `domain/`, with no I/O. Persistence constraints (unique
  indexes, `NOT NULL`) back them up but are not the only enforcement.

## 2. Concepts that need explicit semantics

| Concept           | Representation and rules                                                                                                                                                                      |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Money**         | Integer **centavos** in BRL (`amountCents`, currency implicit and fixed to BRL for now). Never floats; never negative except an explicit adjustment/refund concept; arithmetic stays integer. |
| **Weight**        | Integer **grams**. Greater than zero for a shipped parcel.                                                                                                                                    |
| **Dimensions**    | Integer **millimeters** (length, width, height), each greater than zero. Volume and the carrier's cubic weight are derived, not stored.                                                       |
| **Quantity**      | Positive integer count of units of an item.                                                                                                                                                   |
| **CEP**           | 8 digits, stored without punctuation (`01310100`). Validated for format only; existence is not checked.                                                                                       |
| **CNPJ**          | 14 digits, stored without punctuation, check digits validated.                                                                                                                                |
| **Instant**       | A point in time: `timestamptz`, handled as UTC. "Occurred at" (carrier time) and "recorded at" (our time) are always distinct attributes.                                                     |
| **Duration**      | Lead time in whole **business days** or hours, as the carrier states it; the unit is part of the value.                                                                                       |
| **Tracking code** | Opaque string issued by a carrier; unique **per carrier**, not globally.                                                                                                                      |
| **Fiscal key**    | NF-e access key (44 digits). CT-e likewise. Stored as references; never generated here.                                                                                                       |

## 3. Orders

**Aggregate: `Order`** — root and only aggregate in the context.

| Part                        | Notes                                                                             |
| --------------------------- | --------------------------------------------------------------------------------- |
| `id`, `externalReference`   | `externalReference` is unique per source platform.                                |
| `Recipient` (VO)            | Name, document (CPF/CNPJ), contact. Personal data (LGPD): minimize and never log. |
| `DeliveryAddress` (VO)      | Street, number, complement, district, city, state (UF), `CEP`.                    |
| `OrderItem` (child)         | SKU, description, `Quantity`, unit `Weight`, `Dimensions`, unit value (`Money`).  |
| `declaredValue` (`Money`)   | Sum basis for insurance and carrier quotes.                                       |
| `status`, `receivedAt`      | See state machine.                                                                |
| `fiscalDocument` (VO, opt.) | NF-e key and number.                                                              |

**State machine**

```
received ──(complete data)──► ready_to_ship ──(shipped)──► shipped
    │  ▲                             │
    │  └──(data fixed)── pending_data ◄──(data invalidated)
    └──────────────(cancel)──────────┴──────────► cancelled
```

States: `received`, `pending_data`, `ready_to_ship`, `shipped`, `cancelled`.

**Invariants**

1. `externalReference` is unique per source; importing it twice never creates a second order.
2. An order has at least one item; every item has positive quantity, weight and dimensions.
3. `declaredValue` is zero or more; the order total is never silently recomputed from items.
4. `ready_to_ship` requires a valid address (CEP well-formed, UF known) and measurable items.
5. `shipped` can only follow `ready_to_ship` and only when a shipment was dispatched.
6. A `shipped` order cannot be edited or cancelled in Orders; changes become an occurrence.
7. The recipient and address of an order do not change after `shipped`.

## 4. Carriers

**Aggregate: `Carrier`** — contains its services and coverage.

| Part                       | Notes                                                                                                     |
| -------------------------- | --------------------------------------------------------------------------------------------------------- |
| `id`, `legalName`, `cnpj`  | `cnpj` unique.                                                                                            |
| `active`                   | Inactive carriers are never offered for quotation.                                                        |
| `CarrierService` (child)   | Code, name, kind (standard, express…), `active`, limits (max weight, max dimensions, max declared value). |
| `CoverageRange` (VO)       | CEP range `from..to` per service; ranges of one service must not overlap.                                 |
| `trackingCodePattern` (VO) | Optional format used to validate and recognize tracking codes.                                            |

**Invariants**

1. `cnpj` is valid and unique; `legalName` is not empty.
2. Service codes are unique within a carrier.
3. A `CoverageRange` has `from <= to` and both are valid CEPs; ranges of a service never overlap.
4. Limits, when present, are positive.
5. An inactive carrier or service cannot be selected for new quotations, but existing shipments
   keep working.
6. A service can serve a parcel only if it is within every limit it declares **and** its destination
   CEP is in coverage.

## 5. Freight (quotations)

**Aggregate: `Quotation`** — one request and the quotes returned for it.

| Part                    | Notes                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| `id`, `orderId`         | References the order by ID.                                                                       |
| `QuotationRequest` (VO) | Snapshot at request time: destination `CEP`, parcel `Weight`/`Dimensions`, `declaredValue`.       |
| `Quote` (child)         | `carrierId`, `serviceId`, `price` (`Money`), `leadTime` (`Duration`), `validUntil`, or a failure. |
| `selectedQuoteId`       | Set once.                                                                                         |
| `status`                | `requested` → `quoted` → `selected` \| `no_quote` \| `expired`.                                   |

**State machine**

```
requested ──► quoted ──(select)──► selected
    │            │
    │            └──(validity passes, nothing selected)──► expired
    └──(no valid quote)──► no_quote
```

**Invariants**

1. A quotation is bound to **one** order and to the request snapshot; order data is never read
   again once requested. Only the order's status is checked, when selecting.
2. Only quotes from active carriers and services that cover the destination are requested.
3. A quote has either a price **and** lead time, or a failure reason — never both, never neither.
4. `price` is zero or more (free shipping is valid); `leadTime` is positive.
5. `selectedQuoteId` refers to a valid, unexpired quote of the same quotation, and can be set
   only once, while the order is ready to ship.
6. A selected quote is frozen: price, lead time, carrier and service never change afterward.
7. A quote past `validUntil` cannot be selected.
8. A `quoted` quotation with no valid quote left is `expired`, whether or not that was stored yet.

## 6. Shipments

**Aggregate: `Shipment`** — owns its lifecycle, not the event history.

| Part                                    | Notes                                                                  |
| --------------------------------------- | ---------------------------------------------------------------------- |
| `id`, `orderId`, `quoteId`              | References by ID; an order has at most one **active** shipment.        |
| `carrierId`, `serviceId`                | Plus a **snapshot** of the carrier and service names at decision time. |
| `Parcel` (VO)                           | Weight and dimensions actually shipped.                                |
| `Destination` (VO)                      | Address copy; independent of `DeliveryAddress` in Orders.              |
| `agreedPrice`, `promisedBy`             | `Money` and the date promised, from the selected quote.                |
| `trackingCode`                          | Set when the carrier issues it; unique per carrier.                    |
| `FiscalReference` (VO)                  | NF-e key; CT-e key when known.                                         |
| `status`, `dispatchedAt`, `deliveredAt` | See state machine.                                                     |

**State machine**

```
created ──(dispatch)──► dispatched ──► in_transit ──► out_for_delivery ──► delivered
   │                        │              │                │
   │                        │              ├────────────────┴──► returning ──► returned
   │                        │              └──► lost
   └──(cancel)──► cancelled └──(cancel, approved)──► cancelled
```

States: `created`, `dispatched`, `in_transit`, `out_for_delivery`, `delivered`, `returning`,
`returned`, `lost`, `cancelled`. `delivered`, `returned`, `lost` and `cancelled` are final. The
diagram shows the usual path; carrier reports may skip steps forward, never backwards (see
[Shipments 001](../specifications/shipments-001-shipment-lifecycle.md)).

**Invariants**

1. A shipment is created only from a **selected, unexpired** quote of the same order.
2. An order has at most one active (non-final) shipment.
3. `agreedPrice`, carrier and service equal those of the quote and never change.
4. `dispatched` requires a `trackingCode` (or an explicit carrier-without-code exception, Q4 below).
5. Status moves only along the transitions above; a final state never changes.
6. Cancelling a `dispatched` or later shipment requires an approval and is recorded with who
   approved it (not an ordinary transition).
7. `deliveredAt` is set when, and only when, the status becomes `delivered`.
8. Timestamps are monotonic: `dispatchedAt <= deliveredAt`.

## 7. Tracking, Occurrences and AI Assistant (Tracking and Occurrences implemented: see [Tracking 001](../specifications/tracking-001-tracking-timeline.md) and [Occurrences 001](../specifications/occurrences-001-occurrence-handling.md); the AI assistant is a sketch)

**Tracking — `TrackingEvent`** (an immutable fact; the timeline is a query, not an aggregate)

- Attributes: `id`, `shipmentId` or `unmatched`, `carrierId`, `carrierStatus` (raw),
  `normalizedStatus`, `occurredAt` (carrier time), `recordedAt`, `location`, `source`.
- Invariants: events are **never edited or deleted**; the pair (`carrierId`, `trackingCode`,
  `carrierStatus`, `occurredAt`) is unique, so a duplicate is ignored; `normalizedStatus` belongs
  to the fixed normalized set; `occurredAt` drives ordering, not `recordedAt`.

**Occurrences — `Occurrence`**

- Attributes: `id`, `shipmentId`, `type`, `severity`, `status`, `assignee`, `source`, handling
  history (`OccurrenceAction`), resolution.
- States: `open` → `in_progress` → `resolved` → `closed`; `open`/`in_progress` can go to
  `closed` as `false_positive`; `closed` can be reopened.
- Invariants: at most **one open occurrence per shipment and type and cause**; a resolution
  requires an outcome; financial or irreversible actions record who approved them; history is
  append-only.

**AI Assistant — `ApprovalRequest` and `AuditEntry`**

- `ApprovalRequest`: proposed action, target ids, requester, approver, `pending` → `approved` |
  `rejected` | `expired`; decided once; the executed action must equal the approved one.
- `AuditEntry`: append-only record of what the assistant read, proposed and executed, for whom.

## 8. Shared concepts vs shared domain models

| Shared **concept** (same words, same rules)    | Not a shared **model** (each context has its own)                               |
| ---------------------------------------------- | ------------------------------------------------------------------------------- |
| `Money`, `Weight`, `Dimensions`, `CEP`, `CNPJ` | `Address`: `DeliveryAddress` (Orders), `Destination` (Shipments), quote request |
| `Instant`, `Duration`, `Quantity`              | `Status` enums: order, quotation, shipment, occurrence, normalized tracking     |
| The ID type (UUID)                             | `Carrier` vs `carrierId` + name snapshot elsewhere                              |
| `ApplicationError` kinds for rule violations   | `Parcel` (Shipments) vs `OrderItem` (Orders)                                    |

Primitive value objects (money, weight, CEP…) are tiny and stable; when the **second** module
needs one, extract it to `shared/` as technical code without domain entities (see CLAUDE.md:
extract only when a second module needs it). Until then keep it in the module that needs it.

## 9. Validation against the workflows

| Workflow step                                 | Supported by                                                 |
| --------------------------------------------- | ------------------------------------------------------------ |
| W1 duplicate external reference rejected      | Order invariant 1                                            |
| W1 pending data until complete                | Order states `pending_data`/`ready_to_ship`; invariant 4     |
| W2 only covering, in-limit carriers           | Carrier invariants 3 and 6; Quotation invariant 2            |
| W2 failed/timed-out carriers recorded         | Quote failure reason; Quotation invariant 3                  |
| W2 expired quote cannot be selected           | Quotation invariant 7, state `expired`                       |
| W3 shipment from a valid selected quote       | Shipment invariants 1–3                                      |
| W3 cancel before vs after dispatch            | Shipment state machine; invariant 6                          |
| W4 dedup, out-of-order, unmatched events      | TrackingEvent uniqueness, `occurredAt` ordering, `unmatched` |
| W4 invalid transitions not applied            | Shipment invariant 5 (event still stored)                    |
| W5 no duplicate occurrence for the same cause | Occurrence invariant on open occurrences                     |
| W5/W6 approvals recorded                      | Shipment invariant 6; `ApprovalRequest`; `AuditEntry`        |

**Gaps found while validating**

- W3 allows a failure to obtain a label, but there is no `label_failed` state: it stays `created`
  and the failure is an attribute. Revisit if retries need their own history.
- W4 "stalled tracking" needs a per-carrier expected interval, which no entity holds yet (Q2 of
  the workflows). Candidate: an attribute of `CarrierService`.
- A re-dispatch after a failed first attempt (workflows Q6) is modeled as a **new** shipment, so
  invariant 2 ("one active shipment per order") holds. Confirm with the business.

## 10. Open questions

- **Q1.** Are CPF/CNPJ of the recipient needed, or only what the carrier requires?
- **Q2.** Do carriers support several parcels (volumes) per shipment? The model assumes one.
- **Q3.** Is the declared value the invoice total or a separate insured amount?
- **Q4.** Can a carrier dispatch without issuing a tracking code (e.g. manual collection)?
- **Q5.** Lead time in business days or calendar days, and who defines the holidays calendar?
- **Q6.** Should `Money` allow other currencies (international), or is BRL permanent?
