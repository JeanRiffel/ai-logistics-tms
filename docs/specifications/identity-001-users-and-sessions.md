# Identity 001 — Users and sessions

**Status:** implemented (users, sign-in, sign-out, web sign-in); **the API enforces nothing yet**. **Module:**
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

## HTTP API (`/api/v1`, OpenAPI tag `Authentication`)

| Method and path           | Purpose                                 | Success | Errors        |
| ------------------------- | --------------------------------------- | ------- | ------------- |
| `POST /auth/sessions`     | Sign in with email and password         | `201`   | 400, 401, 429 |
| `POST /auth/sessions/end` | Sign out the `Bearer` token (body `{}`) | `200`   | 401           |

## Web app

- `/sign-in` signs in; **Sign out** is in the header of every other page.
- The token is kept in the `tms_session` cookie: `HttpOnly`, `SameSite=Lax`, `Secure` in
  production, expiring with the session. Browser scripts cannot read it.
- The server adds it as `Authorization: Bearer` to every API call.
- A request without the cookie, or an API `401`, leads to `/sign-in`. The cookie's presence is not
  proof of a session: only the API knows, and it starts refusing with the next slice.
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

Enforcement on business endpoints, permissions in use cases and the occurrence
actor are later slices of ADR-009. No password recovery, MFA or user screens.
