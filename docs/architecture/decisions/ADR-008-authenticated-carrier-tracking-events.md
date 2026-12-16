# ADR-008: Authenticated carrier tracking events

- **Status:** Accepted (2026-12-16), with the amendment below
- **Date:** 2026-12-08

## Context

`POST /api/v1/tracking/events` ([Tracking 001](../../specifications/tracking-001-tracking-timeline.md))
accepts an event from any caller that knows a `carrierId` and a tracking code. Both are easy to
learn: carrier ids appear in the web app and API responses, and tracking codes are given to end
customers. A forged event can move a shipment to `delivered`, `returned` or `lost`, which drives
order status and, later, occurrences and customer messages. The body also declares its own
`source` (`mock`, `webhook`, `manual`), so the timeline cannot tell a forged event from a real one.
Events for unknown tracking codes are stored as unmatched without limit, so anyone can fill the
`tracking` schema.

The general API authentication (see
[authentication-authorization-readiness.md](../authentication-authorization-readiness.md)) is about
users and the web app. Carriers are machines calling one endpoint and need their own credential,
bound to the carrier they speak for, whatever the user authentication becomes.

Security review of 2026-12-08, finding H2.

## Decision

1. **Per-carrier signing secret, owned by the Carriers module.** Each carrier gets a random
   256-bit secret, shown once when issued or rotated (a new `POST /api/v1/carriers/:id/tracking-secret`).
   Carriers stores it encrypted at rest (AES-256-GCM, key from `TRACKING_SECRET_KEY` in
   `shared/config/env.ts`, required in production): HMAC verification needs the secret itself, so a
   one-way hash cannot be used. A carrier may hold two secrets during a rotation window. Carriers
   exposes `verifyTrackingSignature(carrierId, message, signature)` through its `index.ts`; the
   secret never leaves the module.
2. **HMAC-SHA256 over the timestamp and the raw body.** The carrier sends
   `X-Tms-Carrier-Id`, `X-Tms-Timestamp` (Unix seconds) and
   `X-Tms-Signature: v1=<hex HMAC-SHA256(secret, "<timestamp>.<raw body>")>`. The route keeps the raw
   body (Fastify `rawBody` for this route only). It refuses (`401`) a missing or malformed header,
   a timestamp more than **5 minutes** from server time (replay window), or a wrong signature
   (`crypto.timingSafeEqual` on equal-length buffers). The `carrierId` in the body must equal the
   header's, or `403`. The same error and timing are used for an unknown carrier and a wrong
   signature. Replays inside the window are already harmless: ingestion is idempotent (rule 1).
3. **`source` is set by the server**, not the body: `webhook` for a signed carrier call. `manual`
   and `mock` come from other entry points (an operator action, the seed), never from this route.
   The request contract drops `source`; the response keeps it.
4. **Unmatched events are capped.** At most **1 000** unmatched events per carrier in a rolling
   24 h window; beyond it the route answers `429` and stores nothing. Unmatched events older than
   **30 days** are deleted by a retention job (the only deletion of events; matched events stay
   append-only). Both numbers are configuration.
5. The route stays in the Tracking module and stays thin: an `onRequest` hook (Tracking's `http/`)
   reads the headers and calls the Carriers public API; the use case receives a verified
   `carrierId` and the server-side `source`.

Implementation also updates Tracking 001 (authentication, `source`, unmatched cap and retention),
Carriers 001 (secret lifecycle), `.env.example`, the architecture document and the seed (a demo
secret for the mock carrier).

## Amendment at implementation (2026-12-16)

Decided by the user when the work started:

- **No HTTP endpoint issues secrets yet** (replaces the endpoint of decision 1). Until users are
  authenticated, anyone could have called it, obtained a fresh secret and forged events. A secret is
  issued or rotated with `pnpm tracking:secret <carrierId>`, which needs database access. An
  endpoint can follow user authentication.
- The demo plays the carrier with `pnpm tracking:send`, because Swagger UI cannot sign a request.
- The demo seed posts signed events through the route, so they are recorded as `webhook` (this
  replaces `mock` for the seed in decision 3).
- A rotated secret keeps working for **24 hours**. Retention runs when the API starts and hourly.

## Alternatives considered

- **Static API key per carrier** (bearer header). Simpler, but the key travels with every request
  and a leaked log or proxy captures it; no binding to the body, no replay protection. Rejected.
- **mTLS per carrier.** Strong, but needs certificate issuance and TLS termination at the API,
  which the project does not control locally. Possible later in front of the HMAC check.
- **Wait for user authentication.** It does not fit machine callers and leaves the forgery open
  until then. Rejected.
- **Hashing the secret (bcrypt/argon2).** Not possible with HMAC verification, which needs the
  secret; encryption at rest is the closest equivalent.
- **Dropping unmatched events.** Loses real events that arrive before the shipment's tracking code
  is known. Rejected in favour of a cap and a retention period.

## Consequences

- A carrier integration must sign requests; the mock and seed need a signer helper. Tests build a
  signed request through a small helper in `tracking/testing/`.
- Carriers gains a schema change (encrypted secret, key version, rotation timestamp) and its
  migration; Tracking gains a count query for the cap and a retention job.
- The `source` field leaves the request contract: a breaking change for any existing caller
  (only the seed and tests today).
- Losing `TRACKING_SECRET_KEY` invalidates every carrier secret; carriers must be re-issued.
- Clock skew beyond 5 minutes on a carrier rejects its events; the error says why.
