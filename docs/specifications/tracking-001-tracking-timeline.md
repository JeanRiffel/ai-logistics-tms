# Tracking 001 — Tracking event ingestion and timeline

**Status:** implemented (first slice, no real carrier integration). **Module:**
`apps/api/src/modules/tracking`. **Context:** [bounded contexts](../domain/bounded-contexts.md) ·
[entities](../domain/entities-and-invariants.md) §7 · [workflows](../domain/operational-workflows.md) W4 ·
[Shipments 001](shipments-001-shipment-lifecycle.md).

## Scope

Record what carriers report about a shipment, normalized and idempotent, and expose the shipment's
timeline. Each carrier signs what it sends ([ADR-008](../architecture/decisions/ADR-008-authenticated-carrier-tracking-events.md)). Tracking reports; **Shipments decides** the resulting status through
`ShipmentsApi.advanceShipment`. **Out of scope:** webhooks and real carrier adapters (a carrier
adapter only has to produce the provider-neutral event below), re-matching unmatched events when a
tracking code appears later, a review list of unmatched or `unknown` events, per-carrier status
mappings, delay detection and occurrences (W5).

## Model — `TrackingEvent` (immutable, append-only)

| Field                       | Rules                                                                                                                               |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `carrierId`, `trackingCode` | Carrier must exist (`404`). The code is the carrier's; it identifies the shipment.                                                  |
| `carrierStatus`             | The carrier's own wording, 1–100 characters, stored as reported.                                                                    |
| `normalizedStatus`          | `dispatched`, `in_transit`, `out_for_delivery`, `delivery_attempt_failed`, `delivered`, `returning`, `returned`, `lost`, `unknown`. |
| `occurredAt` / `recordedAt` | Carrier time (drives ordering; years 2000–2099) / time the platform stored it. UTC (`timestamptz`).                                 |
| `location`, `source`        | Optional free text (≤200); channel the event came through, set by the server: `webhook` for a signed carrier call.                  |
| `rawReference`              | Optional opaque pointer to the provider payload (≤500). The domain never parses it.                                                 |
| `shipmentId`                | `null` when no shipment has that code for that carrier (**unmatched**, kept, never dropped).                                        |

Status mapping is a pure domain table (`carrier-status.ts`): wording is canonicalized (case,
accents, punctuation) and looked up; anything unmapped becomes `unknown` and is stored raw.

## Business rules

1. **Idempotency:** (`carrierId`, `trackingCode`, `carrierStatus`, `occurredAt`) is unique. A repeat
   is not stored again; the first event is returned with `duplicate: true`.
2. **Ordering:** the timeline is sorted by `occurredAt`, then `recordedAt`, then `id` — always the
   same order, regardless of arrival order.
3. **Status follows the latest progress report only:** after storing (or finding the event already
   stored), the shipment is advanced when the event maps to a progress status (`in_transit`,
   `out_for_delivery`, `delivered`, `returning`, `returned`, `lost`), differs from the current
   status, is the last progress report of the timeline, and Shipments accepts it. Otherwise the event
   is only recorded (`statusApplied: false`). `dispatched`, `delivery_attempt_failed` and `unknown`
   are **informational**: they never change the shipment and do not count when finding the latest
   report (nor do future-dated events, rule 7). Shipments receives the event's `occurredAt`: it
   becomes `deliveredAt`, and an event dated before the dispatch was recorded is refused.
   Reports may skip steps (a first report of `delivered` delivers a `dispatched` shipment;
   [Shipments 001](shipments-001-shipment-lifecycle.md) lists the allowed moves). A step that arrives
   after a later one is history only.
4. Events are never edited, and matched events are never deleted. Unmatched events are deleted 30
   days after being recorded (`TRACKING_UNMATCHED_RETENTION_DAYS`), when the API starts and hourly.
   Provider payloads do not enter the domain.
5. The event is stored before the shipment is advanced; there is no transaction across modules. If
   Shipments fails unexpectedly the error is returned, and resending the event recovers: a duplicate
   runs rule 3 again with the stored event (`duplicate: true`, `statusApplied: true` when it moves
   the shipment). So a resend can also apply an event that Shipments refused earlier and accepts
   now. It never moves an event stored as unmatched.
6. There is no automatic retry. A status that failed to apply stays unapplied if the event is not
   resent, or if a later event is already in the timeline (rule 3).

7. **Future-dated events:** an event whose `occurredAt` is more than **5 minutes** after its
   `recordedAt` (clock-skew tolerance) is taken as a wrong carrier time. It is stored and shown in
   the timeline like any other, but it never changes the shipment and is ignored when finding the
   latest event, so it cannot block the real events that follow. It is judged against its arrival
   time, so waiting or resending does not change the answer.

## Carrier authentication

`POST /tracking/events` accepts only requests signed with the secret of the carrier they speak for:

| Header             | Value                                                                                           |
| ------------------ | ----------------------------------------------------------------------------------------------- |
| `X-Tms-Carrier-Id` | The carrier's id; must equal `carrierId` in the body (`403` otherwise).                         |
| `X-Tms-Timestamp`  | Unix time in seconds, within 5 minutes of the server's clock.                                   |
| `X-Tms-Signature`  | `v1=` + hex HMAC-SHA256 of `<timestamp>.<raw body>`. The key is the secret's 64-character text. |

A missing, malformed, stale or wrong signature answers `401` and stores nothing; an unknown carrier
gets the same answer as a wrong signature. A replay inside the window is harmless (rule 1).

A secret is issued or rotated with `pnpm tracking:secret <carrierId>` and shown once; the previous
one works for 24 more hours. To play a carrier locally: `pnpm tracking:send` (see the README).

Each carrier may add at most **1000 unmatched events in 24 hours** (`TRACKING_UNMATCHED_LIMIT`);
beyond that the answer is `429 TRACKING_UNMATCHED_LIMIT`. Resends and known codes are not limited.

## HTTP API (`/api/v1`, OpenAPI tag `Tracking`)

| Method and path                       | Purpose                         | Success                     | Errors             |
| ------------------------------------- | ------------------------------- | --------------------------- | ------------------ |
| `POST /tracking/events`               | Ingest a provider-neutral event | `201` new · `200` duplicate | 400, 401, 403, 429 |
| `GET /shipments/:shipmentId/tracking` | Timeline, oldest first          | `200`                       | 400, 404           |

## Persistence

Schema `tracking`, table `tracking_events`, unique index on the idempotency key and a timeline
index on (`shipment_id`, `occurred_at`, `recorded_at`, `id`). No foreign keys to other schemas.

## Acceptance criteria

Source, timestamps and raw reference are preserved; duplicates are idempotent; timelines are
deterministic; provider wording stays out of the domain model; unit, HTTP and PostgreSQL
integration tests cover duplicates, ordering and status mapping.
