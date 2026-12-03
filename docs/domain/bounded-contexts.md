# Bounded contexts and module ownership

> **Status:** proposal, derived from the [logistics domain overview](logistics-domain-overview.md).
> It is the input for the workflow and entity cards that follow. Boundaries are cheap to change
> before code exists and expensive afterwards — challenge them now.

Each bounded context maps to one module in `apps/api/src/modules/<m>/` with its own PostgreSQL
schema (ADR-001, ADR-002). A context owns its language, its data and its rules; other contexts
refer to it **by ID** and talk to it **only through its `index.ts`**.

## 1. Context map

```
                       ┌──────────┐        ┌──────────┐
                       │  Orders  │        │ Carriers │
                       └────┬─────┘        └────┬─────┘
                            │ order id          │ carrier / service ids, coverage
                            ▼                   ▼
                       ┌──────────────────────────────┐
                       │   Freight (quotations)       │──── reads Orders & Carriers
                       └──────────────┬───────────────┘
                                      │ selected quote
                                      ▼
                       ┌──────────────────────────────┐
                       │          Shipments           │──── reads Orders, Carriers, Freight
                       └───────┬──────────────┬───────┘
                               │ shipment id  │ shipment id
                               ▼              ▼
                       ┌─────────────┐   ┌─────────────┐
                       │  Tracking   │──►│ Occurrences │
                       └──────┬──────┘   └──────┬──────┘
                              │                 │
                              └────────┬────────┘
                                       ▼
                          ┌─────────────────────────┐
                          │    AI Operations        │  calls the public use cases
                          │    Assistant            │  of every module above
                          └─────────────────────────┘
```

An arrow means "depends on (imports the public API of)". The graph is **acyclic**: upstream
contexts never import downstream ones. Information flowing back upstream (for example a tracking
event changing the shipment status) goes through an explicit command on the upstream module's
public API, never through a reverse import (see section 5).

## 2. Contexts

### Orders

- **Purpose:** know what has to be shipped and for whom.
- **Owns:** the order as received (recipient, delivery address, items, weights/dimensions,
  declared value, external order reference) and its readiness for shipping.
- **Does not own:** how or by whom it is shipped.
- **Depends on:** nothing.

### Carriers

- **Purpose:** know who can transport and under which conditions.
- **Owns:** carriers (legal identity, CNPJ), their service levels, coverage by CEP range,
  operating rules (weight/size limits) and whether they are active.
- **Does not own:** prices for a concrete shipment, shipments, or tracking data.
- **Depends on:** nothing.

### Freight (quotations)

- **Purpose:** answer "how much and how fast, per carrier" for a shipment.
- **Owns:** quotation requests, the quote returned per carrier/service (price in centavos, lead
  time, validity), and the choice of the quote that was selected.
- **Does not own:** the carrier registry (it reads it) or the shipment created from a quote.
- **Depends on:** Orders (what is being shipped), Carriers (who can serve the destination).

### Shipments

- **Purpose:** carry out the dispatch of an order through a chosen carrier service.
- **Owns:** the shipment and its lifecycle status (created → dispatched → in transit →
  delivered / returned / cancelled), the tracking code issued by the carrier, the agreed price and
  deadline, and references to fiscal documents.
- **Does not own:** the detailed history of carrier events (Tracking) or problems (Occurrences).
- **Depends on:** Orders, Carriers, Freight.

### Tracking

- **Purpose:** record what the carrier reports about a shipment, in order and without losing data.
- **Owns:** tracking events (raw carrier status, normalized status, timestamp, location,
  source), deduplication and ordering rules, and the carrier-status → normalized-status mapping.
- **Does not own:** the shipment status itself — it **reports** normalized events and Shipments
  decides the resulting status.
- **Depends on:** Shipments (resolve the shipment, apply a status change).

### Occurrences

- **Purpose:** handle operational problems until they are resolved.
- **Owns:** occurrences (type: delay, failed delivery attempt, damage, loss, return, address
  problem…), their severity, status, assignee, resolution and history of handling.
- **Does not own:** the shipment or the tracking events that triggered it (it stores their IDs).
- **Depends on:** Shipments, Tracking (to open occurrences from events and to show context).

### AI Operations Assistant

- **Purpose:** investigate, recommend and — when authorized — act, in natural language.
- **Owns:** conversations, tool registry, approval requests and the audit trail of what the
  assistant read and did.
- **Does not own:** any business data or rule. Every read and every action goes through the
  **public use cases** of the module that owns the data, exactly like an HTTP request would.
- **Depends on:** all business contexts, through their public APIs only.

## 3. Resolved overlaps

| Overlap                                | Decision                                                                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| "Shipment status" vs "tracking events" | **Shipments** owns the status; **Tracking** owns the events. Tracking calls a Shipments command to apply a status change. |
| "Delay" – tracking fact or problem?    | A late event is a Tracking fact; deciding it is a **problem** and opening one is an Occurrences concern.                  |
| "Carrier" in quotes and shipments      | **Carriers** owns the carrier. Freight and Shipments store `carrierId`/`serviceId` plus the **snapshot** they need.       |
| "Address"                              | Each context stores the address it needs as its own value (no shared `Address` model); Orders is the source.              |
| Carrier integrations (APIs, files)     | The adapter lives in the **consuming** module (quote adapter in Freight, event adapter in Tracking) behind a port.        |
| Fiscal documents (NF-e, CT-e)          | Shipments stores references (keys/numbers); issuing them is out of scope.                                                 |

## 4. Concepts that must not be shared as domain models

Two contexts may both talk about "the same" thing, but each keeps its **own model** shaped for its
needs. Sharing one class couples them.

- **Order vs shipment item.** Orders hold the commercial items; Shipments hold only what is
  physically shipped (weights, dimensions, quantities).
- **Carrier vs carrier reference.** Only Carriers has the full carrier. Others keep `carrierId`
  and the few fields they must freeze (name, service name) at the time of the decision.
- **Address.** Delivery address in Orders, destination in Freight and Shipments: separate value
  objects, copied at the time they are needed.
- **Price.** A quote price, the agreed shipment price and a carrier's tariff are different
  concepts, even though all are integer centavos.
- **Status.** Order, shipment, occurrence and carrier-reported statuses are independent
  state machines. Never reuse one enum across contexts.
- **HTTP contracts** in `@tms/shared` are wire formats, not shared domain models.

## 5. Integration points

| From → To               | Mechanism (initial)                                                                            | Purpose                                             |
| ----------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Freight → Orders        | Public read function (`getOrderForQuotation(orderId)`)                                         | Weights, dimensions, destination, declared value    |
| Freight → Carriers      | Public read function (`findCarriersCovering(cep, …)`)                                          | Candidate carriers and services                     |
| Shipments → Orders      | Public read + command (`markOrderShipped`)                                                     | Validate the order and reflect that it was shipped  |
| Shipments → Freight     | Public read (`getSelectedQuote(quoteId)`)                                                      | Price, deadline and carrier/service of the decision |
| Tracking → Shipments    | Public command (`applyTrackingStatus(shipmentId, status, occurredAt)`)                         | Update the shipment status from normalized events   |
| Occurrences → Tracking  | Public read, optional subscription                                                             | Open or enrich an occurrence from a tracking event  |
| Occurrences → Shipments | Public read / command (`holdShipment`, …)                                                      | Show context; apply resolution actions              |
| AI Assistant → any      | The same use cases exposed to HTTP, wrapped by a tool registry with authorization and approval | Investigate and act on behalf of a user             |

Rules that follow from the architecture:

- Calls are **in-process function calls** to another module's `index.ts`, never HTTP, and never to
  its tables.
- No joins across schemas. A read model that needs data from two contexts is composed in the
  **application layer** of the consumer (by IDs), or later in a dedicated read model.
- If an upstream-to-downstream reaction is needed (e.g. "a shipment was delivered, notify
  Occurrences"), introduce a small in-process domain-event publisher **when the second consumer
  appears**, not before. Until then explicit calls are simpler and keep the graph acyclic.
- Cross-context consistency is eventual where it spans modules; a single use case never writes to
  two schemas in one transaction unless it is explicitly justified in an ADR. The cases today are
  shipment dispatch ([ADR-005](../architecture/decisions/ADR-005-atomic-shipment-dispatch.md)) and
  shipment creation and order cancellation
  ([ADR-006](../architecture/decisions/ADR-006-cancel-open-shipment-with-order.md)).

## 6. Alignment with the architecture

- One module per context under `apps/api/src/modules/<context>/`, with the layers it needs
  (`domain` → `application` → `infrastructure` / `http`).
- One PostgreSQL schema per module (`orders`, `carriers`, `freight`, `shipments`, `tracking`,
  `occurrences`; the assistant uses `assistant`). No cross-schema foreign keys.
- The ESLint boundary rule already forbids reaching into another module's internals; the
  dependency graph above is what the `index.ts` public APIs will expose.
- Modules are built in dependency order: Orders and Carriers → Freight → Shipments → Tracking →
  Occurrences → AI Assistant. This matches the order of the TMS cards on the board.

## 7. Open questions

- Does **Freight** deserve to stay separate from **Carriers**, or is quotation just a Carriers
  capability? Kept separate because it has its own lifecycle (requests, validity, selection) and
  will pull in carrier-specific integrations; revisit if the module stays tiny.
- Should **Tracking** and **Occurrences** merge? Kept separate: events are high-volume facts,
  occurrences are low-volume human workflows.
- Is a domain-event publisher needed earlier than "second consumer"? Revisit when Occurrences
  and the AI Assistant both need to react to shipment changes.
- Where do **carrier credentials/secrets** for integrations live? Not decided; likely Carriers
  configuration, exposed to adapters through a port.
