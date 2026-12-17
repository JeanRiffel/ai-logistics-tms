# Occurrences 001 — Occurrence handling

**Status:** implemented (first slice). **Module:** `apps/api/src/modules/occurrences`. **Context:**
[bounded contexts](../domain/bounded-contexts.md) · [entities](../domain/entities-and-invariants.md) §7 ·
[workflows](../domain/operational-workflows.md) W5 · [Tracking 001](tracking-001-tracking-timeline.md) ·
[Shipments 001](shipments-001-shipment-lifecycle.md).

## Scope

Operational problems as first-class records: open one (manually or from a tracking event), assign
it, investigate with notes, resolve it with an outcome, close it, reopen it — with an append-only,
auditable history. **Out of scope:** automatic detection rules, executing resolution actions
(holding or cancelling a shipment, refunds), approvals for sensitive actions, escalation timers,
authentication (the acting person is declared in the request, see below) and AI suggestions.

## Model

| Field                            | Rules                                                                                                                       |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `shipmentId`, `trackingEventId`  | By ID only. The event is the optional evidence; opening from an event derives and checks the shipment.                      |
| `type`                           | `delay`, `failed_delivery_attempt`, `damage`, `loss`, `return`, `address_problem`, `other`.                                 |
| `severity`                       | `low`, `medium`, `high`, `critical`.                                                                                        |
| `cause`                          | 1–100 characters, trimmed and lowercased. With shipment and type it identifies "the same problem".                          |
| `description`                    | 1–2000 characters.                                                                                                          |
| `source`                         | `manual`, or `tracking_event` when opened from an event.                                                                    |
| `status`, `assignee`             | See lifecycle. The assignee is free text (no users module yet).                                                             |
| `resolution`                     | `outcome` (`delivered`, `returned`, `compensated`, `other`) and a `summary`; set on resolve.                                |
| `closeReason`                    | `resolved` or `false_positive`.                                                                                             |
| `actions[]` (`OccurrenceAction`) | `kind` (`opened`, `assigned`, `note`, `resolved`, `closed`, `reopened`), `actor`, `verified`, `note`, from/to status, time. |

## Lifecycle

```
open ──(assign)──► in_progress ──(resolve)──► resolved ──(close: resolved)──► closed ──(reopen)──► open
  │                    │                                                       ▲
  │                    └────────────(close: false_positive, needs a note)──────┤
  └──(resolve)──► resolved            open ──(close: false_positive)───────────┘
```

| From                  | Action                      | To            |
| --------------------- | --------------------------- | ------------- |
| `open`                | assign                      | `in_progress` |
| `in_progress`         | assign (replaces the owner) | `in_progress` |
| `open`, `in_progress` | resolve                     | `resolved`    |
| `resolved`            | close (`resolved`)          | `closed`      |
| `open`, `in_progress` | close (`false_positive`)    | `closed`      |
| `closed`              | reopen                      | `open`        |
| any but `closed`      | add note                    | unchanged     |

Anything else is refused with `422 OCCURRENCE_INVALID_TRANSITION`.

## Business rules

1. **No duplicates:** a shipment has at most one active (`open`, `in_progress` or `resolved`)
   occurrence per type and cause (`409 OCCURRENCE_ALREADY_OPEN`), enforced by a partial unique
   index. Reopening into a collision fails the same way.
2. An occurrence needs a shipment, directly or through its tracking event. An unknown shipment or
   event is `404`; an event that matches no shipment is `422 TRACKING_EVENT_NOT_MATCHED`; an event of
   another shipment is `422 TRACKING_EVENT_SHIPMENT_MISMATCH`.
3. A resolution needs an outcome and a summary; a false positive needs its reason as a note.
4. The history is append-only; each step writes the new state and its history entry in one
   transaction. Reopening clears the resolution but keeps the earlier entries.
5. Occurrences never change the shipment's status (W5): they record and coordinate handling.
6. **Authoritative state vs suggestions:** only the actions above change an occurrence. A suggestion
   (for example from the AI assistant) is not stored here; it becomes fact when a person, or the
   assistant acting as `assistant`, records an action through the same use cases.
7. The actor of each step is the signed-in caller (the user's name; the assistant shows as itself,
   with the user it acts for). Request bodies do not carry it: a body that sets `actor` is rejected
   with `400`. History written before sign-in keeps the declared actor and has `verified: false`.

## HTTP API (`/api/v1`, OpenAPI tag `Occurrences`)

| Method and path                 | Purpose                                                    | Success | Errors             |
| ------------------------------- | ---------------------------------------------------------- | ------- | ------------------ |
| `POST /occurrences`             | Open (manual or from a tracking event)                     | `201`   | 400, 404, 409, 422 |
| `GET /occurrences`              | List; filter by shipment, status, type, severity, assignee | `200`   | 400                |
| `GET /occurrences/summary`      | Counts by status and severity                              | `200`   | —                  |
| `GET /occurrences/:id`          | Get with the handling history                              | `200`   | 400, 404           |
| `POST /occurrences/:id/assign`  | Assign an owner                                            | `200`   | 400, 404, 422      |
| `POST /occurrences/:id/notes`   | Add an investigation note                                  | `200`   | 400, 404, 422      |
| `POST /occurrences/:id/resolve` | Resolve with an outcome                                    | `200`   | 400, 404, 422      |
| `POST /occurrences/:id/close`   | Close (`resolved` or `false_positive`)                     | `200`   | 400, 404, 422      |
| `POST /occurrences/:id/reopen`  | Reopen a closed occurrence                                 | `200`   | 400, 404, 409, 422 |

## Public application contract

`OccurrencesApi` (in `index.ts`): `findOccurrence(id)` and `openOccurrence(command)`, the latter
through the same use case as HTTP, so detection rules and the assistant open occurrences with the
same checks. It consumes `ShipmentsApi.findShipment` and the new `TrackingApi.findEvent`.

## Persistence

Schema `occurrences`: `occurrences` (partial unique index for rule 1) and `occurrence_actions`
(append-only, foreign key to its occurrence within the same schema). No cross-schema keys.
