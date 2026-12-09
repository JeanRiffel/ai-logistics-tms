# Dashboard 001 — Operational metrics

**Status:** implemented (counts of current state). **Code:** `apps/web/src/app/(app)/page.tsx`,
`apps/web/src/features/dashboard/`. **Context:** [frontend integration](../architecture/frontend-integration.md).

## Scope

The web dashboard shows business indicators that the API can provide **exactly**, next to the
platform health, which is kept separate. Out of scope: indicators the API cannot provide exactly yet
(see Gaps), charts, history, and any AI feature.

## How every metric is measured

Each figure is the `total` of a module's list endpoint called with a filter and `limit=1`. The API
computes `total` with `COUNT(*)` over every matching row, so a figure is never estimated from a page
of items. A metric with several parts (one request per part) fails **as a whole** when one part
fails: a sum of the parts that answered would be wrong. Each metric loads and fails independently.

All metrics describe the **current state** when the page is rendered (the time is shown). They have
no time window: a record counts while it is in one of the listed states. Figures are not cached.

## Metrics

| Metric                     | Definition                                                                                                                                                      | Source (one request per part)                                 | Links to                               |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------- |
| Orders waiting for action  | Orders in `pending_data` or `ready_to_ship`; total and per status.                                                                                              | `GET /api/v1/orders?status=<s>&limit=1` × 2                   | `/orders?status=<s>`                   |
| Active shipments           | Shipments in `created`, `dispatched`, `in_transit`, `out_for_delivery` or `returning` (not `delivered`, `returned`, `lost`, `cancelled`); total and per status. | `GET /api/v1/shipments?status=<s>&limit=1` × 5                | `/shipments?status=<s>`                |
| Unresolved occurrences     | Occurrences in `open` or `in_progress`, per severity (most severe first) and status; total. `resolved` (awaiting confirmation) and `closed` are excluded.       | `GET /api/v1/occurrences?status=<s>&severity=<v>&limit=1` × 8 | `/occurrences?status=<s>&severity=<v>` |
| Platform status (separate) | API and database health.                                                                                                                                        | `GET /health`                                                 | —                                      |

Statuses are disjoint, so a total is the sum of its parts. Empty data shows `0` and a sentence saying
there is nothing in that state; a failed metric shows the error with a retry button and no number.

## Gaps (not shown)

| Wanted indicator      | Why it is not shown                                                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Orders received today | `GET /orders` filters by status only. Counting today's orders would mean reading pages of orders and filtering them in the web app, and "today" needs a time zone the API does not define.              |
| On-time delivery      | Needs every delivered shipment's `deliveredAt` against `promisedBy` over a period; no endpoint aggregates it, and reading all shipments page by page is the misleading, costly path the card rules out. |

Proposed backend task: **BACKEND — Add operational summary counts for the dashboard**: one endpoint
(for example `GET /api/v1/operations/summary`) returning the counts above plus orders received in a
period (`receivedAt` range with an explicit time zone, or a `receivedFrom`/`receivedTo` filter on
`GET /orders`) and delivered/on-time counts over a period. It would also replace the 15 requests a
dashboard load makes today.

## Known limitations

- **Request cost.** One dashboard load makes 16 API calls (15 counts and the health check). They are
  small (`limit=1`), but every web user shares the API's per-IP rate limit (default 100 per minute;
  see frontend integration §9). The summary endpoint above removes this.
- Counts are read at slightly different instants, so a record that changes state during the load can
  appear in two metrics or in none.
