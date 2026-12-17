# Identity 001 — Users and sessions

**Status:** implemented (users, sign-in, sign-out, web sign-in, sign-in required by the API);
**roles are not enforced yet**. **Module:**
`apps/api/src/modules/identity`. **Decision:**
[ADR-009](../architecture/decisions/ADR-009-user-authentication-and-authorization.md).

## Model

| Record    | Rules                                                                                                                                   |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `User`    | Email (unique, stored lowercase), name (1–100), role (`viewer`, `operator`, `admin`), password of 12–200 characters stored as `scrypt`. |
| `Session` | SHA-256 of a random 256-bit token, user, creation, last use and latest end. The token is never stored.                                  |

Roles are fixed permission sets (`domain/permissions.ts`).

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

Permissions in use cases and the occurrence
actor are later slices of ADR-009. No password recovery, MFA or user screens.
