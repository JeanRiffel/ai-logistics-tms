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

All metrics describe the **current state**. They have no time window: a record counts while it is in
one of the listed states.

**Freshness.** The web server reuses each metric's counts for up to **15 seconds** across page loads
and users (`cachedRead` in `apps/web/src/lib/api/read-cache.ts`), because every web user shares the
API's per-IP rate limit. Any write the web app sends to the API clears them, so a change made in the
web app shows on the next load; a change made outside it (for example a tracking event posted to the
API) shows within 15 seconds. Only successful counts are kept: a failed metric is read again on the
next load. The page says so next to the time it was loaded.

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

- **Request cost.** Counting takes 15 rate-limited API calls (`limit=1`); the health check is not
  rate limited. Reusing the counts for 15 seconds bounds the dashboard to about 60 of the 100
  requests per minute that all web users share (see frontend integration §9), even when it is
  reloaded continuously; a write in the web app followed by a dashboard load still costs 15. The
  summary endpoint above removes this.
- Counts can be up to 15 seconds behind changes made outside the web app.
- Counts are read at slightly different instants, so a record that changes state during the load can
  appear in two metrics or in none.
