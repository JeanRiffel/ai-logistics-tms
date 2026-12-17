# ADR-009: User authentication and authorization

- **Status:** Accepted (2026-12-16)
- **Date:** 2026-12-16

## Context

The API has no user authentication: whoever reaches it reads and changes everything, and each
occurrence step records an `actor` the caller declares (security review of 2026-12-08, finding M1).
Carriers are already authenticated on their one endpoint
([ADR-008](ADR-008-authenticated-carrier-tracking-events.md)).

The requirements are in
[authentication-authorization-readiness.md](../authentication-authorization-readiness.md). The ones
that shape this choice: authenticate at the API's HTTP edge and deny by default (§3); the web app
forwards the user's credential from its server side, never from the browser (§3.4); use cases
receive an explicit caller and enforce permissions themselves (§4); the AI assistant never exceeds
its user (§5).

Two facts about the system: the browser never calls the API (Server Components and Server Actions
do, through `@tms/api-client`), and this is a teaching project that must run locally with the shared
PostgreSQL, without paid services or extra infrastructure.

## Decision

1. **The API owns users and sessions**, in a new `identity` module (schema `identity`): email, name,
   role, password hash, active flag.
2. **Passwords** are hashed with `scrypt` from `node:crypto` (per-user salt, parameters stored with
   the hash). No new dependency.
3. **Sessions are opaque tokens** (256 random bits). The database stores only their SHA-256. A
   session ends after **8 hours without use** or **24 hours** in total, on logout, or when the user
   is deactivated.
4. **Transport:** `POST /api/v1/auth/sessions` (email, password) returns the token. The API accepts
   it only as `Authorization: Bearer`, never from a cookie. Sign-in has its own, stricter rate
   limit, and answers the same way for an unknown email and a wrong password.
5. **Web:** the token is kept in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` in production) set by
   a Server Action; `getApiClient()` reads it and sends the Bearer header. Cross-site submissions are
   covered by the `Origin` check Next.js applies to Server Actions.
6. **Deny by default:** an `onRequest` hook in `shared/http` requires a session for `/api/v1`. The
   public list is explicit: `/health`, sign-in, carrier ingestion (signed, ADR-008) and, outside
   production, `/docs`. The hook receives an `authenticate(token)` function wired by the module
   registry, so `shared/` does not import `modules/`.
7. **Caller and permissions:** a `CallerContext` (id, kind, name, permissions) in
   `shared/application` is passed to use cases. Permissions are named per operation
   (`orders:read`, `orders:write`, …) and roles are fixed sets of them, in code:

   | Role       | Can                                                            |
   | ---------- | -------------------------------------------------------------- |
   | `viewer`   | read everything                                                |
   | `operator` | read, and change orders, quotations, shipments and occurrences |
   | `admin`    | the above, plus carriers, carrier secrets and users            |

8. **Users are created from the command line** (`pnpm users:create`); there is no self-registration.
   Outside production the demo seed creates one account per role with a documented password.
9. **No switch turns authentication off**, in any environment. Tests sign in through a helper.
10. **AI assistant:** acts with its user's context, restricted to the permissions also granted to the
    assistant. Operational approval stays a separate, later decision (readiness §5.6).

Implementation note (slice 3): the hook runs at `preParsing`, not `onRequest`, so that the per-route
rate limit, itself an `onRequest` hook, also counts refused requests.

Implementation note (slice 4): carrier ingestion needed a permission no role has
(`tracking:write`, held by the signed carrier's caller), and the web learns what to offer from
`GET /api/v1/auth/session` rather than from a second cookie.

Implementation note (slice 5): the history shows the caller's name (its id when it has none), plus
`verified`, a column that is `false` for rows written before the migration. Request bodies became
strict, so a leftover `actor` is a `400` instead of being ignored.

## Alternatives considered

- **External OpenID Connect provider** (Keycloak, Auth0, Clerk). Standard, offers MFA and recovery,
  and keeps passwords out of this database. But it adds a service to run locally or a paid account,
  and the project would mostly be configuring it. Rejected for now; it replaces decisions 1–5
  without touching 6–10, which is where most of the work is.
- **Signed tokens (JWT) issued by the API.** No session lookup, but revoking needs a deny list or
  short lives with refresh tokens. With one API and one database, a lookup is cheaper than that.
- **Authentication only in the web app** (for example Auth.js), with the API trusting what the web
  sends. The API would stay open to anyone who reaches it. Rejected (readiness §3.4).
- **A shared API token or HTTP Basic.** Little work, but no individual identity: `actor` would stay
  unverified, which is the finding being fixed.

## Consequences

- Every request and every occurrence step has a verified author; `DEMO_OPERATOR` and the `actor`
  field leave the contracts (breaking, readiness §7.1). Old history rows are marked unverified.
- The project now stores personal credentials and must treat them with care. **Not covered:**
  password recovery, password change by the user, MFA and user management screens. A lost password
  is reset from the command line.
- One database read per request to resolve the session.
- Every existing route test, the seed and the README walkthrough need a signed-in caller.
- An HTTP endpoint for carrier secrets (ADR-008 amendment) becomes possible, for `admin`.
- Production needs TLS in front of both the web app and the API, since a Bearer token is as good as
  the password while it lives.

## Implementation slices

Each one is a card and a pull request; the system stays usable after each.

1. `identity` module, `users:create`, sign-in and sign-out, `CallerContext`. Nothing is enforced yet.
2. Web sign-in page and token forwarding; seed accounts.
3. Deny by default on `/api/v1`, with `401` tests on every route.
4. Permissions in use cases by role, with `403` tests; the assistant's tool registry uses the same
   caller.
5. Occurrence actor from the caller; remove `DEMO_OPERATOR`.
