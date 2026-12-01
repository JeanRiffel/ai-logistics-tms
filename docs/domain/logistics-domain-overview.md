# Logistics domain overview

> **Status:** draft — assumptions in section 7 are unvalidated and should be confirmed before they
> drive design. This document is the input for bounded-context discovery
> (see the "Identify Bounded Contexts and Module Ownership" task).

## 1. Purpose

AI Logistics TMS helps an e-commerce operation in Brazil get paid orders to customers: choose the
carrier, ship, follow the delivery and resolve what goes wrong. Its distinguishing feature is an
**AI Operations Assistant** that investigates problems and executes authorized operations through
the same use cases as the HTTP API.

Business outcomes the product targets:

- **Lower freight cost** by quoting several carriers per shipment and choosing consciously.
- **On-time delivery** by tracking every shipment and surfacing delays early.
- **Less manual follow-up** by turning tracking events and problems into actionable occurrences.
- **Faster, safer operations** by letting managers ask in natural language and approve actions.

## 2. Target operation

The reference operation is an **online seller (or a small group of them) shipping parcels
domestically in Brazil** through third-party carriers (e.g. national postal service, courier
companies, regional carriers). Stock is held in one or more own warehouses or a fulfillment
partner; the TMS starts when an order is ready to be shipped and ends when the delivery is
completed, returned or closed.

Typical shape: tens to a few thousand parcels per day, B2C deliveries, a small operations team,
multiple carriers with different prices, deadlines and coverage by postal code (CEP).

## 3. Actors

| Actor                          | Type     | Responsibility                                                                            |
| ------------------------------ | -------- | ----------------------------------------------------------------------------------------- |
| **Logistics manager**          | Human    | Owns carrier choices, cost and service level; investigates problems; approves actions.    |
| **Logistics operator**         | Human    | Day-to-day: dispatches shipments, handles occurrences, contacts carriers and customers.   |
| **Customer (recipient)**       | External | Receives the parcel; may be absent, reject it, or request a return.                       |
| **Carrier**                    | External | Collects, transports and delivers parcels; publishes prices, deadlines and tracking data. |
| **E-commerce platform / ERP**  | System   | Source of orders; may receive shipment status back.                                       |
| **AI Operations Assistant**    | System   | Investigates, recommends and — when authorized — acts on behalf of a human.               |
| **Customer support** (planned) | Human    | Answers "where is my order?" using tracking and occurrence data.                          |

The assistant never has more rights than the human it acts for; sensitive actions require human
approval (see the AI cards on the board).

## 4. Capabilities

| Capability            | What it answers                                                                |
| --------------------- | ------------------------------------------------------------------------------ |
| **Orders**            | What needs to be shipped, to whom, with which items, weight and dimensions?    |
| **Carriers**          | Who can transport, which services they offer and where they cover?             |
| **Freight quotation** | How much and how fast would each carrier deliver this shipment?                |
| **Shipments**         | Which carrier and service was chosen, and what is the dispatch state?          |
| **Tracking**          | Where is the parcel and what happened to it so far?                            |
| **Occurrences**       | What went wrong (delay, failed attempt, damage, loss, return) and who handles? |
| **AI Assistant**      | Why is this late? What should I do? Do it (if I am allowed to approve it).     |

## 5. Order-to-delivery lifecycle

```
Order placed ──► Order accepted for shipping ──► Freight quoted ──► Carrier/service selected
      │                                                                      │
      │                                                                      ▼
      │                                                            Shipment created
      │                                                                      │
      │                                                         Dispatched / collected by carrier
      │                                                                      │
      │                                                  In transit ◄── tracking events ──►
      │                                                                      │
      │                          ┌───────────────────────────────────────────┼─────────────────────┐
      │                          ▼                                           ▼                     ▼
      │                     Delivered                              Delivery problem         Returned
      │                                                         (occurrence opened)               │
      │                                                                      │                     │
      └──────────────────────────────────────────────────────  Resolved / re-attempted / closed ◄──┘
```

1. **Order intake.** An order arrives from the e-commerce platform with recipient, address (CEP),
   items, weight/dimensions and declared value.
2. **Quotation.** For a shipment, prices and lead times are obtained from the carriers that cover
   the destination.
3. **Selection.** A carrier/service is selected (by rule or by a human) based on cost, deadline
   and reliability.
4. **Shipment.** A shipment is created for the order with the chosen service, then handed to the
   carrier (dispatch/collection). Fiscal documents (NF-e, CT-e) accompany the goods.
5. **Tracking.** The carrier reports events (collected, in transit, out for delivery, delivered…).
   Events are recorded in order and drive the shipment status.
6. **Occurrences.** Problems — whether reported by the carrier or detected by the system (e.g.
   overdue delivery) — are opened, assigned, handled and closed.
7. **Closure.** The shipment ends delivered (proof of delivery), returned to sender, or closed as
   lost/cancelled, with the cost and outcome retained for analysis.

## 6. Goals and constraints

**Goals**

- A single, consistent view of every shipment and its problems.
- Decisions on carriers backed by data (cost, deadline, delivery performance).
- Operations executable by API and by the AI Assistant through the same use cases.

**Constraints**

- Brazilian context: CEP-based coverage, BRL currency (integer centavos), NF-e/CT-e fiscal
  documents, LGPD for personal data of recipients.
- Carriers differ in integration quality; data may arrive late, duplicated or out of order.
- Modular monolith with one PostgreSQL schema per module: modules reference each other by ID
  only (ADR-001, ADR-002).
- AI actions must be authorized, auditable and approved by a human when sensitive.

## 7. Assumptions

These shape the design and are **not yet validated**:

1. Orders come from an external platform; the TMS is not an e-commerce storefront.
2. One shipment carries one order's parcel(s) to one destination; consolidation is out of scope.
3. All deliveries are domestic (Brazil); addresses are identified by CEP.
4. Quotations are obtained per shipment on demand and stored with the quote that was chosen.
5. Carrier integration is initially simulated or via a thin adapter; real carrier APIs come later.
6. A single tenant (one seller) at first; multi-tenancy is not designed in.
7. Prices are in BRL and calculated per quote; there are no negotiated contract tables yet.

## 8. Out of scope (for now)

- Warehouse management, picking/packing and inventory.
- Storefront, payment, checkout and customer accounts.
- Last-mile fleet routing and own-fleet driver management.
- International shipping and customs.
- Carrier invoicing reconciliation and freight audit.
- Fiscal document _issuance_ (NF-e/CT-e are referenced, not generated).
- Reverse-logistics programs beyond handling a returned parcel as an occurrence.
- Multi-tenancy, billing and customer-facing tracking portal.

## 9. Open questions

- Which carriers and integration types (API, file, scraping) matter first?
- Who selects the carrier: always a human, an automatic rule, or the assistant under approval?
- What is the expected volume, and does it affect how tracking events are ingested?
- Which fiscal data must the system store versus merely reference?
- Which assistant actions are sensitive enough to need approval?

## 10. Glossary (initial)

| Term                  | Meaning                                                                     |
| --------------------- | --------------------------------------------------------------------------- |
| **CEP**               | Brazilian postal code (8 digits); basis of coverage and pricing.            |
| **NF-e**              | Electronic invoice for the sale of goods.                                   |
| **CT-e**              | Electronic transport document issued by the carrier.                        |
| **CNPJ**              | Brazilian company tax ID (carriers, sellers).                               |
| **Service level**     | A carrier's product (e.g. standard, express) with price and deadline rules. |
| **Lead time**         | Promised time from dispatch to delivery.                                    |
| **Proof of delivery** | Evidence that the recipient received the parcel.                            |
| **Occurrence**        | An operational problem tied to a shipment that needs handling.              |

A full ubiquitous-language glossary will grow alongside the entity and bounded-context documents.
