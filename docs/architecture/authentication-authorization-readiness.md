# Authentication and Authorization Readiness

> Status: requirements, partly implemented. The approach, caller identity and permission model are
> decided in [ADR-009](decisions/ADR-009-user-authentication-and-authorization.md). Done:
> authentication (§3), permissions in use cases (§4), the assistant's caller (§5.1–5.4) and the
> occurrence actor (§7.1). Pending: operational approval and audit (§5.6–5.7).

## 1. Purpose and current state

Every route needs a session except a short public list
([Identity 001](../specifications/identity-001-users-and-sessions.md)), and every operation takes a
permission from the caller's role. Occurrence steps record the signed-in caller (§7.1).

What already exists and will be reused: the `unauthorized` (401) and `forbidden` (403) error kinds in
`shared/errors` and their mapping in `shared/http/error-handler.ts`, request ids, and log redaction of
sensitive headers.

This document lists the requirements that the future design must satisfy. It does not select
technology.

## 2. Three distinct concerns

These are separate mechanisms and must not be conflated in code or in the AI Assistant design.

| Concern                  | Question it answers                                                                   | Failure result                       |
| ------------------------ | ------------------------------------------------------------------------------------- | ------------------------------------ |
| **Authentication**       | Who is the caller, and is that claim verified?                                        | `401 unauthorized`                   |
| **Authorization**        | Is this caller allowed to perform this operation on this resource?                    | `403 forbidden`                      |
| **Operational approval** | Should this _specific, impactful action_ proceed now, given a human has confirmed it? | Action held as pending, not executed |

- Authentication establishes identity. It says nothing about what the identity may do.
- Authorization is a policy decision based on the verified identity (roles/permissions, and where
  needed resource scope such as tenant or ownership). It is deterministic and applies to every
  caller, human or AI.
- Operational approval is a workflow safeguard layered **on top of** authorization for high-impact
  actions (for example cancelling shipments in bulk or changing a carrier on dispatched orders). It
  is only reachable by callers that are already authorized; it never grants permissions. Being
  authorized does not imply an action runs without approval, and an approval never overrides a
  denied authorization.

## 3. Authentication boundary for HTTP requests

Requirements:

1. Authentication happens **at the HTTP edge of `apps/api`**, before any route handler runs, as
   cross-cutting code in `shared/http` (a Fastify hook/plugin). Modules never parse credentials,
   tokens or sessions.
2. Business endpoints under `/api/v1` require authentication by default (deny by default). Public
   routes are an explicit, reviewed allowlist (expected: `/health`, and `/docs` only where
   acceptable for the environment).
3. The outcome of authentication is a verified, transport-agnostic **caller identity** (see §4).
   Credential formats (headers, cookies, tokens) do not leak past the edge.
4. The web app (`apps/web`) authenticates users and forwards the credential server-side through
   `@tms/api-client`; the API never trusts identity data supplied by the browser or by request
   bodies. The API base URL and credentials stay server-side, consistent with the current `API_URL`
   handling.
5. Unauthenticated and unauthorized failures use the existing error envelope and error codes, without
   revealing whether a resource exists to callers who may not see it.
6. Credentials and tokens are never logged; the logger's redaction list must cover every credential
   carrier that is introduced.

   Implemented in `apps/api/src/shared/logging/logger.ts`:
   - Request logs carry no headers or bodies. If headers are logged explicitly (under `headers` or
     `req.headers`), `Authorization`, `Proxy-Authorization`, `Cookie`, `Set-Cookie`, `X-API-Key` and
     `X-Auth-Token` are censored.
   - Values of these query parameters are censored in logged URLs (case, `-` and `_` ignored):
     `access_token`, `refresh_token`, `id_token`, `token`, `api_key`, `key`, `client_secret`,
     `secret`, `password`, `authorization`, `auth`, `jwt`, `session`, `signature`, `sig`, `code`.
   - Secrets placed in a URL path or under another name are **not** detected. Do not design APIs
     that put credentials there.

7. Non-human callers (the AI Assistant, integrations, background jobs) have their own identity type.
   They are not anonymous and do not run with ambient or "system" privileges by default.

Out of scope here: which identity provider, protocol or token format satisfies these requirements.

## 4. Caller identity and permissions in use cases

Requirements:

1. Use cases receive the caller explicitly as a parameter (for example an `actor`/`CallerContext`
   argument), consistent with the project's explicit dependency injection. No global, async-local or
   service-locator access to "the current user".
2. The caller context is a small plain type owned by the application layer: caller id, caller kind
   (human user, AI assistant acting for a user, integration, system job), and granted permissions
   and/or scope. It contains no HTTP, Fastify or token types, so `domain/` stays pure.
3. **Authorization is enforced in the application layer** (inside or immediately around the use
   case), not only in routes. HTTP route guards may reject early as an optimization, but a use case
   must remain safe when called from any entry point.
4. Routes stay thin: authenticate (edge) → build the caller context → call the use case → map the
   result. They contain no permission logic beyond declaring what the operation requires.
5. Permissions are named per operation (for example `orders:create`), declared next to the use case
   that needs them, so they can be listed, reviewed and tested. Resource-level rules (ownership,
   tenant scope) are decided by the owning module using its own data.
6. Modules that call each other through `modules/<m>/index.ts` pass the caller context along; a
   module does not escalate privileges when calling another module.
7. Authorization decisions for sensitive operations are auditable: who, what, on which resource,
   when, outcome, and for AI-initiated actions also the originating user and request.
8. Tests: every use case covers the allowed and denied paths; every route covers `401` and `403`
   mappings in addition to the existing success/validation tests.

## 5. AI Assistant tools

Requirements:

1. AI tools invoke the **same use cases** as the HTTP API, never repositories, SQL or HTTP calls that
   bypass the application layer. This is already an architectural driver; here it becomes a security
   requirement.
2. Every tool call carries a caller context, so authorization runs through the same code path as a
   direct API call. There is no separate or weaker authorization path for AI tools, and no
   tool-specific allowlist that substitutes for permission checks.
3. The assistant acts **on behalf of** an authenticated user. Its effective permissions are at most
   the intersection of the user's permissions and the permissions explicitly granted to the
   assistant; it can never exceed the user. An assistant with no user context gets read-only or no
   access, never elevated access.
4. The model's output is untrusted input. Tool arguments are validated like any request, and
   identity, permissions and scope are never taken from model-generated text or tool arguments.
5. A denied authorization is returned to the model as a normal tool error and is not retried through
   another route.
6. Impactful or hard-to-reverse tools require **operational approval** (§2): the tool records a
   pending action and a human with sufficient permission confirms it before execution. Which actions
   count as impactful is a per-operation, declared property, reviewed with the permission list.
7. AI-initiated actions are distinguishable in the audit trail from direct human actions.

## 6. Readiness conditions

All of the following must hold before **either** (a) any write endpoint is exposed beyond a trusted
local environment, **or** (b) the system is deployed to any non-local environment, **or** (c) any AI
tool that changes state is enabled.

- [x] An ADR records the chosen authentication approach, caller identity model and permission model.
- [x] Authentication runs at the HTTP edge with deny-by-default for `/api/v1`, and the public-route
      allowlist is explicit.
- [x] A caller context type exists and is passed explicitly into use cases; no use case reads
      identity from ambient state.
- [x] Every state-changing use case declares and enforces its required permission in the application
      layer, with allowed/denied tests.
- [x] Every route has `401` and `403` tests.
- [ ] AI tools go through the same use cases with a caller context; tests prove an assistant cannot
      perform an operation its user is not authorized for.
- [ ] Impactful operations are identified and gated by operational approval before AI tools can
      trigger them.
- [ ] Audit records exist for state-changing operations, including AI-initiated ones.
- [x] Credentials and tokens are excluded from logs and error responses.
- [ ] Secrets for authentication are provided through validated configuration
      (`shared/config/env.ts`) and are not committed; non-local environments fail fast when they are
      missing.
- [ ] Transport security (TLS) is terminated in front of the API, and CORS is restricted to known
      origins for non-local environments.
- [ ] `docs/architecture/architecture.md` and `CLAUDE.md` are updated to describe the implemented
      mechanism.

## 7. Planned changes tied to authentication

Findings of the 2026-12-08 security review whose fix needs authentication. They are plans, not
code; each is implemented with the authentication work (or earlier, where noted, once approved).

### 7.1 Occurrence `actor` comes from the caller (M1)

> Implemented (Auth 5/5). The plan below is kept as the reason for the change. As built: the
> display value is the caller's name (its `callerId` when it has none; the assistant adds
> `(for <user id>)`); `occurrence_actions.verified` is `false` for rows that existed before the
> migration and `true` for every new one; request bodies are strict, so `actor` is a `400`.

Today every occurrence request body (open, assign, note, resolve, close, reopen in
`packages/shared/src/occurrences/occurrences.contract.ts`) carries a client-declared `actor`
(1–100 characters), and the history records it as given. Anyone can act as anyone, including as
`assistant`. Plan:

1. Occurrence use cases take a `CallerContext` parameter (§4.1) instead of an `actor` field in their
   input, and record `caller.callerId` (and `onBehalfOf` for the assistant) in the action history.
2. The request schemas drop `actor`; the route builds the `CallerContext` from the authenticated
   request (§3.3). This is a breaking contract change: `@tms/api-client` and the web forms stop
   sending it in the same change.
3. The response keeps `actor` on actions, now as a display value derived from the verified identity;
   existing history rows keep the declared names, marked as unverified (for example a
   `verified: false` column defaulting to `false` for old rows).
4. The AI assistant's write tools (§5) pass their `CallerContext` through the same use cases, so its
   actions show as `ai_assistant` on behalf of the user (§5.7).
5. Tests: the body cannot set the actor (an `actor` field is rejected as unknown), and the recorded
   actor equals the caller.

### 7.2 Cross-site requests to a local API (L1)

A browser on the operator's machine can be made, by any web page, to send a "simple" cross-site
request (no preflight: `POST` with `text/plain`, `application/x-www-form-urlencoded` or
`multipart/form-data`) to the API on `127.0.0.1`. CORS hides the response but the request runs.
Routes with a JSON body are safe today by accident: a `text/plain` body fails Zod validation and
form encodings have no parser (`415`). The **body-less** state-changing routes are not:
`POST /api/v1/orders/:id/cancel` and `POST /api/v1/shipments/:id/cancel` ran on an empty
`text/plain` request.

Two steps:

1. **Implemented.** An `onRequest` hook (`shared/http/require-json-content-type.ts`, every
   matched route; all write routes are under `/api/v1`) refuses with `415`
   (`UNSUPPORTED_MEDIA_TYPE`) any `POST`, `PUT`, `PATCH` or `DELETE` whose `content-type` is not
   `application/json`, before the body is parsed. `application/json` is not a simple content type,
   so a cross-site request needs a preflight, which CORS denies for unknown origins. The two cancel
   routes declare an empty body (`EmptyRequestBodySchema`, `z.strictObject({})` in `@tms/shared`) and
   callers send `{}`; Fastify refuses an empty body under `application/json`. Neither
   `@tms/api-client` nor the web app calls a cancel route yet; cancel methods added later must send
   `{}`. The seed does. Swagger UI sends the declared body.
2. **With authentication.** Bearer tokens sent in the `Authorization` header (never cookies) by the
   web app's server side (§3.4). A browser never attaches them to cross-site requests, so the
   content-type rule becomes defense in depth. If cookies are ever chosen instead, they need
   `SameSite=Strict` and a CSRF token, decided in the authentication ADR.

## 8. Non-goals of this document

- Selecting an identity provider, protocol, token format or session strategy.
- Defining the concrete role and permission catalog (it follows the business modules).
- Multi-tenancy design, unless the product requires it; if it does, it must be decided in the same
  ADR as the caller identity model.
