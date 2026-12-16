# Dashboard 001 — Operational metrics

**Status:** implemented. **Code:** `apps/web/src/app/(app)/page.tsx`,
`apps/web/src/features/dashboard/`, `apps/web/src/lib/time/operations-period.ts`, and the
`GET /<module>/summary` routes of Orders, Shipments and Occurrences. **Context:**
[frontend integration](../architecture/frontend-integration.md).

## Scope

The web dashboard shows business indicators that the API provides **exactly**, next to the platform
health, which is kept separate. Out of scope: charts, history, comparisons between periods, and any
AI feature.

## How every metric is measured

Each module answers one summary request (`GET /api/v1/<module>/summary`). The module counts its own
records in the database (`GROUP BY` and `COUNT(*)` over every row, in its own schema), so a figure is
never estimated from a page of items and no query crosses module schemas. A summary lists every
status, with `0` for those without records, so the web app never infers a missing count.

A dashboard load makes **3 rate-limited requests** (one per module) plus the health check, which is
not rate limited. Each metric loads and fails on its own: one module failing does not hide the
others. Figures are read when the page loads and are not cached.

## Time windows and time zone

The large numbers describe the **current state** and have no time window: a record counts while it
is in one of the listed states.

Two figures cover a period. The API has **no time zone**: a summary takes `from` and `to` as
instants with an offset and counts the half-open period `[from, to)`, echoing it back in UTC. The web
app decides where a day starts, in the operations time zone **America/Sao_Paulo**, the same for every
user, and shows the days and the zone next to each figure:

- **Today**: from local midnight to the next local midnight.
- **Last 7 days**: today and the 6 days before it, whole local days.

## Metrics

| Metric                         | Definition                                                                                                                                                                                             | Source                                         | Links to                               |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- | -------------------------------------- |
| Orders waiting for action      | Orders in `pending_data` or `ready_to_ship` now; total and per status.                                                                                                                                 | `GET /orders/summary` → `byStatus`             | `/orders?status=<s>`                   |
| Orders received today          | Orders whose `receivedAt` is in today's period.                                                                                                                                                        | `GET /orders/summary?from&to` → `received`     | —                                      |
| Active shipments               | Shipments in `created`, `dispatched`, `in_transit`, `out_for_delivery` or `returning` (not `delivered`, `returned`, `lost`, `cancelled`); total and per status.                                        | `GET /shipments/summary` → `byStatus`          | `/shipments?status=<s>`                |
| Delivered on time, last 7 days | Of the shipments whose `deliveredAt` is in the last 7 days, the share delivered at or before `promisedBy`, rounded down to a whole percent and shown with both counts; `—` when nothing was delivered. | `GET /shipments/summary?from&to` → `delivered` | —                                      |
| Unresolved occurrences         | Occurrences in `open` or `in_progress`, per severity (most severe first) and status; total. `resolved` (awaiting confirmation) and `closed` are excluded.                                              | `GET /occurrences/summary` → `byStatus`        | `/occurrences?status=<s>&severity=<v>` |
| Platform status (separate)     | API and database health.                                                                                                                                                                               | `GET /health`                                  | —                                      |

Statuses are disjoint, so a total is the sum of its parts. Empty data shows `0` and a sentence saying
there is nothing in that state; the period figures still show below it. A failed metric shows the
error with a retry button and no number. On-time delivery is rounded down so that a single late
delivery never shows as 100%.

## Known limitations

- `promisedBy` is set when the shipment is created, from the quote's lead time in business days
  (Mon–Fri UTC, no holidays); "on time" inherits that approximation.
- The period counts have no index on `orders.received_at` alone or on `shipments.delivered_at`; they
  scan the table, which is fine at the current volume.
- The three summaries are read at slightly different instants, so a record that changes state during
  the load can appear in two metrics or in none.
- "Received today" has no list to link to: `GET /orders` filters by status only.
