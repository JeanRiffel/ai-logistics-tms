# Core operational workflows

> **Status:** draft, derived from the [domain overview](logistics-domain-overview.md) and the
> [bounded contexts](bounded-contexts.md). Workflows describe the _business_ behavior; they are
> the input to use cases and acceptance tests, not an implementation design. Status names are
> working terms until the entity and invariants document fixes them.

## Conventions

- **Terms:** _order_, _shipment_, _quotation_ (the request) and _quote_ (one carrier's answer),
  _carrier service_, _tracking event_, _occurrence_ — as defined in the overview glossary.
- **Owner** is the bounded context that executes the step and owns the resulting state.
- **Decision point** marks where a rule, a human or the AI Assistant chooses. **Approval** marks a
  decision that needs an explicit human confirmation.
- **Actor** is the logistics _manager_ or _operator_ unless noted. The AI Assistant may perform
  any step an authorized human can, through the same use case, subject to the approvals listed.

| #   | Workflow                           | Trigger                          | Main contexts                    |
| --- | ---------------------------------- | -------------------------------- | -------------------------------- |
| W1  | Order intake and shipment prep     | Order received from the platform | Orders                           |
| W2  | Freight quotation and selection    | Order ready to ship              | Freight, Carriers, Orders        |
| W3  | Shipment creation and dispatch     | Quote selected                   | Shipments, Orders, Freight       |
| W4  | Shipment tracking                  | Carrier reports an event         | Tracking, Shipments              |
| W5  | Occurrence handling                | Problem detected or reported     | Occurrences, Tracking, Shipments |
| W6  | AI-assisted investigation / action | A user asks the assistant        | AI Assistant + any               |

---

## W1 — Order intake and shipment preparation

**Trigger:** an order arrives from the e-commerce platform (API call, file or manual entry).
**Owner:** Orders.

1. Receive the order with recipient, delivery address (CEP), items, weights/dimensions, declared
   value and the external order reference.
2. Validate: required data present, CEP well-formed, weights/dimensions positive, external
   reference not already imported.
3. Register the order as **received**.
4. Check shipping readiness: complete address, measurable parcel, and — if required — the fiscal
   document (NF-e) reference.
5. Mark the order **ready to ship** (automatically when all checks pass, otherwise it stays
   **pending data**).

**Outcomes:** an order **ready to ship**; or **pending data** with the missing items listed.

**Exceptions and alternates**

| Situation                                  | Handling                                                                      |
| ------------------------------------------ | ----------------------------------------------------------------------------- |
| Duplicate external reference               | Reject as a conflict; do not create a second order; return the existing one.  |
| Invalid or incomplete address              | Keep as **pending data**; operator corrects the order.                        |
| Missing weight/dimensions                  | Keep as **pending data**; quotation is blocked until supplied.                |
| Order changed or cancelled by the platform | Allowed while no shipment was dispatched; otherwise opens an occurrence (W5). |

**Decision points:** none beyond validation. **Approvals:** none.

---

## W2 — Freight quotation and carrier selection

**Trigger:** an order is **ready to ship** (or an operator requests a requote).
**Owner:** Freight (reads Orders and Carriers).

1. Request a quotation for the order: destination CEP, weight, dimensions, declared value.
2. Find candidate carrier services: active, covering the destination, within weight/size limits.
3. Ask each candidate for a quote (price in centavos, lead time, validity) through its adapter.
4. Collect the answers within a time limit; record each quote or the reason it failed.
5. Present the valid quotes ranked by the active criterion (cheapest, fastest, balanced).
6. **Decision point — select a quote.**
7. Record the selected quote and freeze its price, lead time and carrier/service.

**Outcomes:** one **selected quote** attached to the quotation; or **no quote available**.

**Selection policy (initial):** a human selects; the assistant may recommend. Automatic selection
by rule is a later option and must be an explicit, configurable policy.

**Exceptions and alternates**

| Situation                            | Handling                                                                              |
| ------------------------------------ | ------------------------------------------------------------------------------------- |
| No carrier covers the destination    | Quotation ends **no quote available**; operator reviews address or adds a carrier.    |
| A carrier fails or times out         | Record the failure; continue with the other carriers; allow a retry for that carrier. |
| All carriers fail                    | **No quote available**; retry later; surface it as a problem to the operator.         |
| Quote expires before selection       | Selection is refused; request a fresh quotation.                                      |
| Selected quote more expensive than X | **Approval** by a manager when it exceeds a configured threshold (open question Q1).  |

---

## W3 — Shipment creation and dispatch

**Trigger:** a quote was selected for an order. **Owner:** Shipments.

1. Create the shipment from the order and the selected quote, copying only what is needed
   (destination, parcel, carrier/service, agreed price and deadline). Status **created**.
2. Obtain the carrier's tracking code and, where applicable, the shipping label.
3. Attach the fiscal document references (NF-e; CT-e once the carrier issues it).
4. Hand the parcel to the carrier (collection or drop-off) and record the dispatch.
5. Status **dispatched**; tell Orders the order was shipped.

**Outcomes:** a **dispatched** shipment with a tracking code; or a **cancelled** shipment.

**Exceptions and alternates**

| Situation                                 | Handling                                                                          |
| ----------------------------------------- | --------------------------------------------------------------------------------- |
| Carrier refuses or fails to issue a label | Shipment stays **created**; retry or return to W2 to choose another carrier.      |
| Quote no longer valid at creation         | Refuse; requote (W2).                                                             |
| Cancel before dispatch                    | Allowed; status **cancelled**; the order returns to **ready to ship**.            |
| Cancel after dispatch                     | Not a status change by itself: requires a carrier request and an occurrence (W5). |
| Not collected by the carrier in time      | Detected as an overdue dispatch; opens an occurrence (W5).                        |

**Approvals:** cancelling a **dispatched** shipment needs manager approval (it may cost money).

---

## W4 — Shipment tracking

**Trigger:** the carrier reports an event (push or poll). **Owner:** Tracking; the resulting
status change is owned by Shipments.

1. Receive the carrier event (raw status, timestamp, location, source).
2. Identify the shipment by tracking code; if unknown, keep it aside as **unmatched**.
3. Deduplicate: ignore an event already recorded.
4. Record the event in the shipment's timeline by the time the **carrier** says it happened,
   not by arrival time.
5. Normalize the carrier status to the platform's normalized status.
6. Ask Shipments to apply the status; Shipments accepts only valid transitions.
7. If the event indicates a problem or the delivery is overdue, hand over to W5.

**Normalized statuses (working set):** _dispatched_, _in transit_, _out for delivery_,
_delivery attempt failed_, _delivered_, _returning_, _returned_, _lost_, _unknown_.

**Outcomes:** an up-to-date timeline and shipment status; **delivered** closes the shipment with
proof of delivery.

**Exceptions and alternates**

| Situation                                      | Handling                                                                     |
| ---------------------------------------------- | ---------------------------------------------------------------------------- |
| Duplicate event                                | Ignored silently; counted for diagnostics.                                   |
| Out-of-order event                             | Stored in timeline order; status changes only if it is the latest and valid. |
| Informational event (e.g. failed attempt)      | Stored; does not change the status nor count as the latest report.           |
| Event dated before the dispatch was recorded   | Stored; the status is not changed.                                           |
| Event dated in the future (over 5 min skew)    | Stored; never changes the status nor counts as the latest event.             |
| Unknown carrier status                         | Stored raw with normalized status _unknown_; flagged for mapping review.     |
| Invalid transition (e.g. back from delivered)  | Event is stored but the status is not changed; flagged as an inconsistency.  |
| Event for an unknown tracking code             | Kept as **unmatched** and reviewed; never silently dropped.                  |
| No event for longer than the expected interval | Treated as a possible delay → W5.                                            |

---

## W5 — Occurrence detection, investigation and resolution

**Trigger:** a problem is reported by the carrier, detected by a rule (overdue delivery, failed
attempt, stalled tracking), raised by customer support, or created manually. **Owner:** Occurrences.

1. **Open** an occurrence with type (delay, failed delivery attempt, damage, loss, return,
   address problem, other), shipment, severity and source. Avoid duplicates for the same cause.
2. **Triage:** assign an owner and a priority.
3. **Investigate:** gather the shipment, the tracking timeline and the carrier's information; the
   assistant can compile this and propose a cause.
4. **Decision point — choose an action:** contact the carrier, request a re-delivery or address
   correction, hold or cancel the shipment, send a replacement, refund, or accept the situation.
5. **Execute** the action (sensitive ones need approval) and record it in the occurrence history.
6. **Resolve** with an outcome and **close** after confirmation.

**Outcomes:** occurrence **resolved** (shipment delivered, returned or compensated) or **closed
without action** with a stated reason.

**Exceptions and alternates**

| Situation                                     | Handling                                                                          |
| --------------------------------------------- | --------------------------------------------------------------------------------- |
| Same problem detected twice                   | Attach to the open occurrence instead of opening another.                         |
| The shipment is delivered while it is open    | Suggest resolution; a human confirms closure.                                     |
| Carrier does not answer                       | Escalate after a configured time; raise severity.                                 |
| Problem reported on a shipment already closed | Reopen the shipment history in the occurrence; do not change the shipment status. |
| Detection rule fires wrongly                  | Close as **false positive**; keep the reason to tune the rule.                    |

**Approvals:** any action with financial impact (refund, replacement, claim) or that is hard to
reverse (cancel a dispatched shipment) needs manager approval. Contacting the carrier or adding
notes does not.

---

## W6 — AI-assisted investigation and action

**Trigger:** a user asks the assistant a question or requests an operation.
**Owner:** AI Operations Assistant (data and rules stay with the modules it calls).

1. Understand the request and identify the data and tools needed.
2. **Read:** call the public use cases to gather facts the user is allowed to see.
3. **Explain / recommend:** answer with evidence (which shipments, events, quotes) and, when
   relevant, a recommended action with its expected effect.
4. If an action is requested or accepted: check authorization for the user.
5. **Decision point — approval:** read-only and low-impact actions run directly; sensitive actions
   are shown as a proposal and executed only after explicit human approval.
6. **Execute** through the same use case as the HTTP API; record request, evidence, approval and
   result in the audit trail.

**Outcomes:** an answer, an executed action, or a refusal with the reason.

**Exceptions and alternates**

| Situation                             | Handling                                                             |
| ------------------------------------- | -------------------------------------------------------------------- |
| User lacks permission                 | Refuse and say what is missing; never run it under another identity. |
| Ambiguous request                     | Ask for clarification; do not guess a target shipment/order.         |
| Approval rejected or times out        | Do nothing; record the outcome in the audit trail.                   |
| A use case fails or the data is stale | Report the failure as-is; do not invent results.                     |
| Action affects many records           | Require approval of the whole set before executing any.              |

---

## Human decisions and approvals

| Decision / action                              | Workflow | Who decides                        | Approval needed                     |
| ---------------------------------------------- | -------- | ---------------------------------- | ----------------------------------- |
| Fix an order pending data                      | W1       | Operator                           | No                                  |
| Select the carrier quote                       | W2       | Operator (assistant may recommend) | Manager above a cost threshold (Q1) |
| Cancel a shipment before dispatch              | W3       | Operator                           | No                                  |
| Cancel a dispatched shipment                   | W3       | Manager                            | Yes                                 |
| Review unmatched or unknown carrier statuses   | W4       | Operator                           | No                                  |
| Choose a resolution action for an occurrence   | W5       | Operator                           | If financial or irreversible        |
| Refund, replacement, claim against the carrier | W5       | Manager                            | Yes                                 |
| Any sensitive action proposed by the assistant | W6       | The human the assistant acts for   | Yes, explicit                       |

## Open questions

- **Q1.** What cost threshold, if any, requires a manager to approve the selected quote?
- **Q2.** How long before a shipment with no tracking event counts as stalled, per carrier?
- **Q3.** Which carrier statuses map to which normalized status? Needs real carrier data.
- **Q4.** Are returns (customer or carrier initiated) a separate workflow or occurrences only?
- **Q5.** Who may approve: any manager, or specific roles? Authentication and roles do not exist
  yet and shape W6.
- **Q6.** Is a shipment ever re-dispatched with a new carrier after a failed first attempt, and is
  that a new shipment or the same one?
