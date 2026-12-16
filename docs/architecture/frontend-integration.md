# Frontend–API integration

How `apps/web` reads from and writes to the API. Reference implementations: `carriers` (a list with
a small form on the same page, a detail page that edits the record) and `orders` (list, detail page
and a long form), each in
`apps/web/src/app/(app)/<module>/` and `apps/web/src/features/<module>/`.

## 1. How a request flows

```
browser ──▶ Next.js server ──▶ @tms/api-client ──▶ apps/api
            Server Component (read)    validates the response
            Server Action (write)      against @tms/shared
```

The browser never calls the API and never learns its address. Reads happen in Server Components,
writes in Server Actions. Client Components exist only for interactivity (forms, retry button).

| Concern                    | Where                                                  |
| -------------------------- | ------------------------------------------------------ |
| HTTP, contract validation  | `packages/api-client`                                  |
| Client instance            | `lib/api/server.ts` — `getApiClient()` (`server-only`) |
| Call that may fail         | `lib/api/load.ts` — `callApi()`                        |
| Error → user text          | `lib/api/public-error.ts` — `toApiFailure()`           |
| Forms                      | `lib/forms/form-state.ts`, `components/forms/`         |
| Filters and pagination     | `lib/url-state.ts`, `components/list/`                 |
| Empty, error, retry states | `components/feedback/`                                 |
| One module's UI and logic  | `features/<module>/`; `app/` only holds routes         |

Request and response types come from `@tms/shared`; never redeclare them. No `fetch` outside the
client, and no API URL outside `lib/config/env.ts`.

## 2. Adding a resource to the API client

The client has `health`, `carriers`, `orders`, `quotations`, `shipments`, `tracking` (the timeline only) and `occurrences`. A module adds its resource with its first screen, in
`packages/api-client/src/api-client.ts`, with a test:

```ts
shipments: {
  get: (id: string, signal?: AbortSignal) =>
    http.request('GET', `${SHIPMENTS}/${pathSegment(id)}`, ShipmentSchema, withSignal(signal)),
},
```

- Take the path, method and schemas from the module's route file in `apps/api`, not from memory.
- Pass every id through `pathSegment()`.
- Actions without a body (`POST /orders/:id/cancel`) simply omit `body`.

## 3. Reading

```tsx
const api = getApiClient(); // outside callApi: a ConfigError must not look like an outage
const result = await callApi('orders.list', () => api.orders.list(query));
return result.ok ? <OrderList page={result.data} /> : <ErrorState failure={result.failure} />;
```

- Wrap the part that waits for data in `<Suspense>` with a `Skeleton` fallback. Key it by the query
  (`key={JSON.stringify(query)}`) so a new filter or page shows the skeleton again.
- Render an empty list with `EmptyState`, and treat an offset past the end separately.
- On a detail page, call Next's `notFound()` for an id that is not a UUID and when
  `result.failure.kind === 'not_found'`; add `loading.tsx` and `not-found.tsx` next to the page.
- Responses are not cached (`cache: 'no-store'`): operational data must be current. The one
  exception is the dashboard's counts, reused for 15 seconds through `cachedRead`
  (`lib/api/read-cache.ts`) to spare the shared rate limit; every write sent through
  `getApiClient()` clears that cache. Do not use it for lists or details a user acts on.

## 4. Writing

Three files, as in `features/carriers/`:

1. `<operation>.ts` — pure logic: read the `FormData`, adapt formatting (punctuation, units,
   money to centavos), `validateForm()` with the request contract, then
   `callApi(name, call, 'write')`. Returns a `FormState`. Tested without Next.js.
2. `actions.ts` — `'use server'`; calls the above with `getApiClient()` and `refresh()` on success.
3. `<operation>-form.tsx` — Client Component with `useActionState`: `TextField` with
   `defaultValue={state.values.x}` (React resets the form after an action), `FormMessage`, and a
   submit button disabled while `pending`.

Edit forms (`features/carriers/edit-carrier-form.tsx`):

- Fill each field with `state.values.x ?? record.x`, and return no values on success, so the fields
  show the saved record after `refresh()`.
- Send only the fields the form edits. A status change is its own button, sending the wanted state
  rather than a toggle.

Long forms (`features/orders/order-form.tsx`):

- Name each field after its path in the request (`recipient.name`, `items.0.sku`), so contract and
  API errors land on it without a mapping table.
- Also handle `onSubmit` (`preventDefault`, then call the action in a transition): React then does
  not reset the form, so nothing typed is lost. `action` stays for use without JavaScript.
- When the result has its own page, `redirect()` there from the action instead of returning
  success.

Contracts check shape only; rules such as CNPJ check digits live in the API, whose `400` details
are placed next to the field by name. Do not re-implement domain rules in the web app.

Writes are never retried automatically: the API has no idempotency keys. When no usable answer
arrives, the message says the change may or may not have been saved.

Typed text is converted by `lib/parse.ts` (reais to centavos without floating point, whole numbers,
punctuation of CPF/CNPJ/CEP) and shown by `lib/format.ts`. Instants are shown with
`<LocalDateTime>`, in the browser's locale and time zone (UTC until hydrated).

A page may combine modules: `orders/[id]` passes freight's button to `OrderDetails` as `actions`,
so one module's views do not import another's.

When the answer can remove the buttons that were pressed (selecting a quote), keep one form and its
message around all of them (`features/freight/quote-comparison.tsx`), and `refresh()` after a refusal
that shows the screen was out of date.

A button without fields (dispatch, cancel) follows the same pattern: a form with hidden inputs.
Values from hidden inputs are user input like any other.

A record with several steps (`features/occurrences/occurrence-actions.tsx`) offers only the forms its
status allows, as the API's transition table says; the API still decides, and its refusal is shown
and followed by `refresh()`. One action state serves every form, with field names prefixed by the
step (`resolve.summary`) so each form shows only its own errors. Steps that only another step can
undo (resolve, close, reopen) are confirmed in an `AlertDialog` (`components/ui/alert-dialog.tsx`)
before the action runs; input that is already incomplete skips the dialog and gets its field errors.

**Actor without authentication.** Occurrence requests carry a declared `actor`. The web app takes it
from one server setting, `DEMO_OPERATOR` (`lib/config/env.ts` → `loadDemoOperator()`), added by the
Server Actions — never from a form field — and every occurrence page says, with
`DemoOperatorNotice`, that steps are recorded under that unverified demo identity. It goes away when
the actor comes from the caller ([authentication readiness](authentication-authorization-readiness.md)
§7.1).

## 5. Errors

`toApiFailure()` is the only place where API errors become text. Branch on `failure.kind` or
`failure.code`, never on the message.

| Response                    | `kind`                       | Message shown                                |
| --------------------------- | ---------------------------- | -------------------------------------------- |
| `400`                       | `validation`                 | Generic, plus `fieldErrors` from the details |
| `401` / `403`               | `unauthorized` / `forbidden` | Generic (no authentication yet)              |
| `404`                       | `not_found`                  | Generic                                      |
| `409`                       | `conflict`                   | The API's own message (domain rule)          |
| `422`                       | `business_rule`              | The API's own message (domain rule)          |
| `429`                       | `rate_limited`               | Seconds to wait, from `Retry-After`          |
| `502` `503` `504`, no reply | `unavailable`                | Generic                                      |
| Timeout (10 s)              | `timeout`                    | Generic                                      |
| `500`, contract mismatch    | `unexpected`                 | Generic                                      |

- Messages of `ApplicationError` for conflicts and business rules in the API are therefore shown to
  users: write them accordingly.
- `requestId` is displayed as "Reference" and appears in the API logs. The full error, with its
  cause, is only in the web server log.
- What is not an `ApiClientError` (bugs, `ConfigError`) is rethrown and reaches
  `app/(app)/error.tsx`, which shows only Next's digest.

## 6. Filters and pagination

The URL is the state. `parseListQuery(ListXQuerySchema, searchParams)` reads it with the API's own
query contract, ignoring invalid values; `FilterLinks` and `Pagination` build links with
`hrefWith()`. Changing a filter returns to the first page. Both work without client JavaScript.

## 7. Configuration

`API_URL` is the main setting. It is private: never rename it to `NEXT_PUBLIC_*`.
`DEMO_OPERATOR` (default `demo-operator`, at most 100 characters, never `assistant`) is the demo
identity recorded as the actor of occurrence steps until there is sign-in (§4).

| Environment       | Value                                                                   |
| ----------------- | ----------------------------------------------------------------------- |
| Local development | `http://localhost:3333` (default when unset)                            |
| Containers        | The API's service name on the container network, e.g. `http://api:3333` |
| Production        | Required; the first API call fails with `ConfigError` if missing        |

The repository has no container images for `api` or `web` yet, so the container row is guidance
that has not been exercised.

## 8. Testing

- Client resources: fake `fetch`, assert method, URL, body and error mapping.
- Form logic: the real client over a fake `fetch`.
- Components: `renderToStaticMarkup` in a `*.test.tsx` for markup.
- Interaction (adding rows, keeping input after a rejection): Testing Library, with
  `// @vitest-environment jsdom` at the top of the file and the `actions` module mocked.
- Real Server Actions, streaming and navigation need a check in a running app.

## 9. Known limitations

- **No authentication.** A Server Action is a public endpoint, so whoever reaches the web app can
  write through it. See [authentication readiness](authentication-authorization-readiness.md).
  When it arrives, `getApiClient()` builds a client with the user's credential and every action
  checks the caller.
- **Shared rate limit.** The API limits by client IP, and all web users reach it from the web
  server's: they share one quota (default 100 requests per minute). The dashboard reuses its counts
  for 15 seconds so that it does not use up that quota on its own (Dashboard 001). Solving it needs
  the web app to forward the user's address and the API to trust it (`TRUST_PROXY`).
- **Domain validation details are not placed on fields.** The API sends field errors raised by
  route schemas as `body.<field>`, but those raised inside a use case or entity (for example an
  occurrence opened without a shipment, or a false positive without a reason) as `<field>`, which
  `toApiFailure` does not map. The occurrence forms collect those two documented required fields
  themselves; the general fix belongs in the API.
- **No stale-screen detection.** The record `version` is not part of the API, so the UI cannot
  tell that a user acted on outdated data (see architecture §4.4).
