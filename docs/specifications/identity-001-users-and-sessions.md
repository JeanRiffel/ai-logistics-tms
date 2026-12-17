# Identity 001 — Users and sessions

**Status:** implemented (users, sign-in, sign-out, web sign-in, sign-in required by the API,
permissions by role).
**Module:**
`apps/api/src/modules/identity`. **Decision:**
[ADR-009](../architecture/decisions/ADR-009-user-authentication-and-authorization.md).

## Model

| Record    | Rules                                                                                                                                   |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `User`    | Email (unique, stored lowercase), name (1–100), role (`viewer`, `operator`, `admin`), password of 12–200 characters stored as `scrypt`. |
| `Session` | SHA-256 of a random 256-bit token, user, creation, last use and latest end. The token is never stored.                                  |

Roles are fixed permission sets (`domain/permissions.ts`).

## Permissions

| Role       | Permissions                                                                     |
| ---------- | ------------------------------------------------------------------------------- |
| `viewer`   | `carriers`, `orders`, `freight`, `shipments`, `tracking`, `occurrences` `:read` |
| `operator` | those, plus `orders`, `freight`, `shipments`, `occurrences` `:write`            |
| `admin`    | those, plus `carriers:write` and `users:manage`                                 |

- Every use case and every operation of a module's public API takes a `CallerContext` first and
  checks one permission (`shared/application/authorization.ts`) before doing anything else. A
  refusal is `403 FORBIDDEN`. Routes only pass the caller along, so an invalid request still
  answers `400`.
- A module that calls another passes its caller on; nothing is escalated.
- Callers that are not users hold only what they need. A carrier's signed request: `tracking:write`,
  `carriers:read`, `shipments:read`. `tracking:write` (recording what a carrier reported, including
  moving the shipment) belongs to no role. Scheduled jobs and command-line tools are `system`
  callers.
- Signing in, signing out, reading one's session and authenticating a request take no permission.
- The AI assistant's caller is its user's permissions intersected with what the assistant is
  granted, which is reading only.

## Rules

1. A session ends after **8 hours without use** or **24 hours** in total, on sign-out, when the user
   is deactivated, or when the password changes.
2. Sign-in answers the same `401 INVALID_CREDENTIALS` for an unknown email, a wrong password and a
   deactivated user, and takes as long.
3. Sign-in is limited to **10 attempts per minute per address** (when rate limiting is on). All web
   users share the web server's address.

## Which routes need a session

Every route, except these (`shared/http/authentication.ts`):

| Public                               | Why                                  |
| ------------------------------------ | ------------------------------------ |
| `GET /health`                        | Probes                               |
| `POST /api/v1/auth/sessions`         | Sign-in                              |
| `POST /api/v1/tracking/events`       | Carriers sign each request (ADR-008) |
| `/docs`, only when not in production | API documentation                    |

Without a live session in `Authorization: Bearer`, the answer is `401 UNAUTHORIZED`, before the
body is read. Refused requests count in the rate limit. An unknown path still answers `404`. No
setting turns this off.

## HTTP API (`/api/v1`, OpenAPI tag `Authentication`)

| Method and path           | Purpose                                 | Success | Errors        |
| ------------------------- | --------------------------------------- | ------- | ------------- |
| `POST /auth/sessions`     | Sign in with email and password         | `201`   | 400, 401, 429 |
| `GET /auth/session`       | Who the token is and what it may do     | `200`   | 401           |
| `POST /auth/sessions/end` | Sign out the `Bearer` token (body `{}`) | `200`   | 401           |

Signing out an ended session answers `401`, like any other request with it.

## Web app

- `/sign-in` signs in; **Sign out** is in the header of every other page.
- The token is kept in the `tms_session` cookie: `HttpOnly`, `SameSite=Lax`, `Secure` in
  production, expiring with the session. Browser scripts cannot read it.
- The server adds it as `Authorization: Bearer` to every API call.
- A request without the cookie, or an API `401`, leads to `/sign-in`. The cookie's presence is not
  proof of a session: the API checks it on every call.
- Sign-out removes the cookie even if the API cannot be reached; that session then ends by its own
  limits.

The web app reads `GET /auth/session` once per request and offers only the actions the user may
perform; a page whose only purpose is such an action says **Not allowed**. This is a convenience:
the API is what refuses. When the session cannot be read, nothing is offered.

## Users (command line only)

```bash
pnpm users:create --email ana@example.com --name Ana --role operator
pnpm users:set-password --email ana@example.com
pnpm users:deactivate --email ana@example.com
```

The password is read from `USER_PASSWORD`; when unset, one is generated and shown once.

## Persistence

Schema `identity`: `users` (versioned) and `sessions` (deleted with their user). Expired sessions
are removed when they are next presented; unused ones stay until the user is deactivated or changes
the password.

## Not covered

The occurrence actor now comes from the caller (the last slice of ADR-009; see Occurrences 001).
No password recovery, MFA or user screens.
