# AI Operations Assistant — Architecture

> Status: design, partly implemented. Built so far: the **tool registry** with seven read-only
> tools (§4, §12). Not built: orchestrator, language model adapter, HTTP, approvals, persistent
> audit. The decision is recorded in
> [ADR-004](decisions/ADR-004-ai-assistant-as-application-orchestrator.md). Implementation follows
> the board cards: operational assistant, investigation, recommendations, human approval and audit
> trail.

## 1. Purpose and principles

The assistant lets an operator ask questions ("where is order 123?", "why is this shipment late?")
and request operations ("open an occurrence", "cancel this shipment") in natural language. It
investigates, recommends and, **when authorized**, acts.

Principles — each one is a testable constraint, not a wish:

1. **The model has no data access.** It can only request _tools_. It never receives a database
   connection, SQL, a repository or a module's tables.
2. **Business rules stay in the modules.** The assistant orchestrates; it never decides what is
   valid. Every read and write goes through the same use cases as the HTTP API, so the same
   validation, state machines and errors apply.
3. **The model proposes, deterministic code disposes.** Tool selection is the model's; validation,
   authorization, approval and execution are ordinary code that does not trust the model.
4. **Every tool call is auditable**: who asked, what was requested, what ran, what came back.
5. **Reading is free, changing is gated.** Capabilities are classified by effect, and the class
   decides whether something runs directly, needs an approval, or is not offered at all.
6. **No autonomy in the MVP.** The assistant acts only inside a request from a human, in that
   human's context. There are no background agents, schedules or self-initiated actions.

## 2. Position in the system

```
 apps/web ──HTTP──► ai-assistant/http ──► application (orchestrator)
                                              │      ▲
                              ┌───────────────┤      │ tool results (data, evidence refs)
                              ▼               ▼      │
                       LanguageModel port   Tool registry ──► tool adapters
                       (infrastructure)     (typed, classified)      │ call only public APIs
                                                                     ▼
                      orders · carriers · freight · shipments · tracking · occurrences
                             (OrdersApi, ShipmentsApi, … in each module's index.ts)

 ai-assistant owns its own PostgreSQL schema: conversations, approval requests, audit entries.
```

`ai-assistant` is one more module with the usual layers (ADR-001). It differs only in what it
depends on: **every other module, through its public API in `index.ts` and nothing else**. No
business module imports `ai-assistant`, and none of them knows an AI exists: a tool is an adapter
owned by the assistant that calls an existing public API. This keeps the dependency arrow one-way
(`ai-assistant → modules`), enforced by the existing `architecture/module-boundaries` lint rule.

```
modules/ai-assistant/
├── domain/           Conversation, ToolCall, ApprovalRequest, AuditEntry, errors. Pure TypeScript.
├── application/      handleMessage, decideApproval, listAudit… (use cases); ports: LanguageModel,
│                     ToolRegistry, repositories. The orchestration loop lives here.
├── tools/            One file per business area: tool definitions that adapt a module's public API.
├── infrastructure/   LanguageModel adapter (provider SDK), Drizzle repositories, ai-assistant.schema.ts
├── http/             Routes: send a message, read a conversation, approve/reject, read audit.
└── index.ts          Wiring. Receives other modules' APIs; receives no `db` for them.
```

The provider SDK exists only inside the `LanguageModel` adapter. Swapping model or vendor changes
one adapter; nothing else imports an AI SDK. Tests use a scripted fake `LanguageModel`.

## 3. End-to-end flow

One **turn** = one user message and the assistant's reply, possibly with several tool calls.

```
 1  Operator ─► POST /api/v1/assistant/conversations/:id/messages {text}
 2  Edge: authenticate ─► CallerContext {user, permissions}            (never from the body)
 3  Orchestrator: load conversation, append the user message, open an AuditEntry for the turn
 4  loop (bounded: max steps, max time, max tokens)
 4a   LanguageModel.complete(system prompt, history, tool descriptions) ─► text | tool call(s)
 4b   for each tool call:
        i.   lookup in the registry            unknown tool        ─► error result to the model
        ii.  validate arguments (Zod)          invalid             ─► error result to the model
        iii. authorize (CallerContext × tool)  denied              ─► error result, audited
        iv.  by effect class:
               read ─────────────► execute via the module's public API
               write, low impact ► execute via the module's public API (audited)
               write, sensitive ─► create ApprovalRequest, do NOT execute ─► "pending approval"
        v.   audit the call and its outcome; return the result (with evidence refs) to the model
4c   until the model answers in text (or a limit is hit)
5  Validate the answer's evidence references against this turn's tool results
6  Respond {message, evidence[], pendingApprovals[]}; close the turn's AuditEntry
```

Approvals run as separate requests (§7): `POST …/approvals/:id/approve` executes the stored,
already-validated action; the model is not involved in executing it.

Rules of the loop:

- **Bounded.** A turn has a maximum number of model calls, tool calls and wall-clock time. Hitting a
  limit ends the turn with an explicit "I could not finish" answer, never a silent retry.
- **Sequential state changes.** Tool calls that change state run one at a time, in order; the first
  failure stops the remaining state-changing calls of the turn.
- **Failures are reported as they are.** A tool error is returned to the model as a structured
  result (`code`, `message`) and the model must say so. The assistant never fabricates a result.
- **Stale data.** Data in the history may be outdated; before proposing or executing a state change
  the action is re-validated against current state by the module's own use case.

## 4. Tools

A tool is a typed adapter over **one** public use case. It is the only thing the model can invoke.

```ts
interface Tool<Input, Output> {
  name: string; // 'shipments.get_timeline'
  description: string; // shown to the model
  input: ZodType<Input>; // arguments are validated here, never trusted
  effect: 'read' | 'write_low' | 'write_sensitive'; // declared in code, never by the model
  requires: Permission; // checked against the CallerContext
  execute(input: Input, caller: CallerContext): Promise<ToolResult<Output>>;
}
```

- The **registry** is an explicit list built in `index.ts`. A tool that is not registered does not
  exist; there is no dynamic discovery and no "run any endpoint" tool.
- A tool's `execute` calls a module's public API and maps its result to a compact, model-friendly
  shape plus **evidence references**. It contains no business logic: if a rule is missing, it is
  added to the owning module so HTTP gets it too.
- Where a module does not expose a needed use case through its public API yet (most use cases are
  reachable only over HTTP today), the module adds it to its `XApi` in `index.ts`. The assistant
  never copies logic or calls HTTP to itself.
- Tool errors keep the `ApplicationError` code (`SHIPMENT_INVALID_TRANSITION`,
  `OCCURRENCE_ALREADY_OPEN`, …), so the model and the operator see the same business error as an
  HTTP client.

### 4.1 Read-only vs state-changing

| Effect            | Runs                                    | Audited | Examples (existing module APIs)                                                                               |
| ----------------- | --------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------- |
| `read`            | Directly, if authorized                 | Yes     | find order, quotation, shipment; shipment tracking timeline; find/list occurrences                            |
| `write_low`       | Directly, if authorized                 | Yes     | open an occurrence, add an investigation note, assign an occurrence, cancel a shipment **before** dispatch    |
| `write_sensitive` | Only after explicit human approval (§7) | Yes     | cancel a **dispatched** shipment, refund / replacement / claim, select a quote above the cost threshold       |
| _not offered_     | Never as a tool                         | —       | operations reserved to other modules (`advanceShipment` belongs to Tracking), bulk or irreversible mass edits |

The classification follows [W1–W6](../domain/operational-workflows.md) ("Human decisions and
approvals"). It is data in the tool definition, reviewed in code review, covered by a test that
fails when a tool has no explicit effect. **The model cannot reclassify a tool, and arguments never
select the class** — a tool whose impact depends on its arguments (for example a quote price) is
split or computed by deterministic code before the class is decided.

## 5. Validation, authorization and errors

Three independent checks, in this order, none skipped for any tool:

1. **Validation** — arguments parse against the tool's Zod schema. Model output is untrusted input:
   unknown fields are rejected, ids are checked as UUIDs, free text has length limits.
2. **Authorization** — the `CallerContext` (see
   [authentication-authorization-readiness.md](authentication-authorization-readiness.md) §4) must
   hold the tool's permission. The caller kind is `ai_assistant` **acting for** a human; the
   effective permissions are the **intersection** of the user's permissions and the assistant's own
   allowlist, so the assistant can never do more than the user, nor more than it was ever allowed.
   It never runs with ambient or system privileges, and never under another identity.
3. **Business rules** — enforced by the use case itself, exactly as for HTTP.

An approval (§7) is a fourth, separate mechanism: it is never a substitute for authorization, and
an approved action is authorized again at execution time.

Error handling:

| Situation                         | Result                                                                                        |
| --------------------------------- | --------------------------------------------------------------------------------------------- |
| Unknown tool, invalid arguments   | Error result to the model (it may correct the call); counted against the step limit           |
| Not authorized                    | Refusal that names what is missing; audited; the assistant says it cannot do it               |
| Business rule or conflict error   | The module's error code and message, passed through                                           |
| Tool throws unexpectedly          | Generic failure to the model; details only in logs (no stack traces or SQL in model context)  |
| Model provider fails or times out | The turn fails with a clear error; nothing partial is executed; state changes already audited |
| Ambiguous request                 | The assistant asks for clarification; it never guesses a target order or shipment             |

## 6. Evidence references

An answer is only useful if the operator can check it. Every tool result carries evidence:

```ts
interface EvidenceRef {
  module: 'orders' | 'carriers' | 'freight' | 'shipments' | 'tracking' | 'occurrences';
  type: string; // 'shipment', 'tracking_event', 'quote'…
  id: string;
  observedAt: string; // when the tool read it (UTC)
  label?: string; // short human text, e.g. "Shipment BR123…"
}
```

- The model must cite the references it used; the response contains `evidence: EvidenceRef[]`.
- Before replying, the orchestrator **verifies that every cited reference appeared in a tool result
  of this turn** and drops or rejects anything else, so an answer cannot point at data the assistant
  never read.
- References are by ID, consistent with the module boundaries. The UI resolves them to links.
- A recommendation (card "Operational Recommendations") is stored as text plus the evidence it
  rests on. It is **not** business state: it has no effect until a person, or the assistant after
  approval, records an action through a use case.

## 7. Human approval

```
 pending ──approve──► approved ──(executed once)──► executed
    │                                 └──(fails)──► failed
    ├──reject──► rejected
    └──(time passes)──► expired
```

When a `write_sensitive` tool is called, nothing runs. The orchestrator stores an
`ApprovalRequest` and tells the model (and the operator) that approval is pending:

- It holds the **exact action**: tool name, validated arguments, target ids, a human-readable
  summary, the evidence, the requesting caller, and a **hash** of tool + arguments.
- It is decided **once**. On approval, the stored action is executed — not a new model call. The
  executed action must equal the approved one (hash check); any difference is refused.
- The approver authenticates in their own request. Who may approve is open (Q5 in the workflows
  doc): the baseline is the human the assistant acts for, and a manager for cancelling a dispatched
  shipment or any financial action. An approver's own permissions are checked; approving never
  grants anything.
- It **expires** (configurable TTL). Expired, rejected and approved requests are all audited.
- At execution the action is authorized again and goes through the module's use case, which
  re-checks current state (a shipment delivered since the proposal makes the cancel fail normally).
- Bulk: an action affecting many records is one approval request covering the whole set; nothing
  runs until all of it is approved.

Approval points are those of the workflows document: cancelling a dispatched shipment; refund,
replacement or claim against a carrier; selecting a quote above the manager threshold (Q1); and any
other action classified `write_sensitive`.

## 8. Audit trail

Append-only `AuditEntry` rows in the assistant's own schema, never edited or deleted:

| Field                      | Content                                                                                                                    |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `conversationId`, `turnId` | Groups everything one user message caused                                                                                  |
| `caller`, `onBehalfOf`     | The authenticated human and the assistant identity                                                                         |
| `kind`                     | `turn_started`, `tool_called`, `tool_denied`, `approval_requested`, `approval_decided`, `action_executed`, `turn_finished` |
| `tool`, `arguments`        | Validated arguments, with sensitive fields redacted                                                                        |
| `outcome`                  | `ok`, `denied`, `invalid`, `business_error`, `failed`, plus the error code                                                 |
| `evidence`                 | The `EvidenceRef`s returned                                                                                                |
| `approvalId`               | Link to the approval that allowed a sensitive action                                                                       |
| `model`, `at`              | Model identifier and version; UTC timestamp                                                                                |

Requirements:

- **Intent before effect.** For a state-changing call the entry is written _before_ execution and
  completed after. If the audit write fails, the action does not run.
- Results are stored as a summary and references, not full payloads, to limit personal data
  (recipient names, addresses). Retention and access to the trail are decided with the
  authentication work.
- The trail lets someone reconstruct _who asked, what the model asked for, what ran, what it
  returned and who approved it_ without trusting the model's own account.

## 9. Security considerations

- **No persistence access for the model**, enforced structurally: the assistant's tools receive
  module APIs, not `db`; the assistant module reads only its own schema; the boundary lint rule
  forbids reaching into other modules' internals or tables.
- **Prompt injection.** Everything returned by tools (carrier statuses, notes, customer names,
  addresses) is data and may contain instructions. It is delivered to the model clearly delimited
  as data, never as system instructions, and — more importantly — cannot widen what the model can
  do: the set of tools, their validation, authorization and approvals do not depend on model
  output or on data content.
- **Least privilege** per tool and per conversation; the assistant allowlist starts small and is
  widened deliberately.
- **No secrets in context.** Credentials, tokens and unrelated personal data are not sent to the
  model; tool outputs are shaped to what the question needs.
- **Rate and cost limits** per user and per turn, on top of the global HTTP rate limit.

## 10. Out of scope for the MVP

Autonomous or background agents, scheduled actions, multi-agent setups, direct database or
free-form query tools, code execution, retrieval over embeddings, fine-tuning and streaming
responses. Each would be a separate decision.

## 11. Prerequisites and build order

| Needed before                        | Why                                                                                                                                                                                                                          |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication and a `CallerContext` | Authorization and approvals need a verified identity ([readiness doc](authentication-authorization-readiness.md)). Until then the existing `actor` fields are declared, not verified, and the assistant must not be exposed. |
| Public APIs of the modules           | Tools adapt `XApi`; missing use cases are added there first.                                                                                                                                                                 |

Board order: _Define the architecture_ (this) → _Tool Registry_ (registry, validation, effect
classes, evidence, fake model) → _Operational Assistant_ (orchestrator, model adapter, HTTP) →
_Investigation_ and _Recommendations_ (read tools and compiled context) → _Human Approval_ →
_Audit Trail_. The audit trail and the approval gate are required **before** any `write_*` tool is
enabled, even if their cards land later: until then the registry offers read tools only.

## 12. Implemented: the tool registry

`modules/ai-assistant/` currently holds only the registry. It has no HTTP route, no schema, no
language model and is not mounted by `modules/index.ts`, so nothing is reachable from outside the
process. `createAiAssistant({ orders, carriers, freight, shipments, tracking, occurrences })` builds it
from the modules' public APIs.

- `domain/caller-context.ts` — the minimal `CallerContext` (id, kind, `onBehalfOf`, permissions
  named `area:read`). Authentication will only have to build this value.
- `application/tool-registry.ts` — `createToolRegistry` checks registration at composition (name
  `area.verb_noun`, unique, description, permission, **effect `read` only**) and runs each call as
  lookup → validate arguments (strict Zod) → authorize → execute → validate output. Authorization
  refuses (`FORBIDDEN`, outcome `denied`) any `ai_assistant` caller without `onBehalfOf`, then checks
  the tool's permission against `caller.permissions`. It never throws:
  it returns `{ ok, data, evidence }` or `{ ok: false, error: { code, message, details? } }`.
  Module errors keep their code; anything unexpected becomes a generic `TOOL_FAILED`.
  `describe()` returns provider-neutral descriptors with a JSON Schema.
- `tools/read-tools.ts` — `orders.get`, `carriers.get`, `freight.get_quotation`, `shipments.get`,
  `tracking.get_timeline`, `occurrences.get`, `occurrences.list`. They omit personal data (recipient
  document, e-mail, phone, carrier CNPJ). `tracking.get_timeline` and `occurrences.list` rely on
  `TrackingApi.listShipmentTimeline` and `OccurrencesApi.listOccurrences`, added for this purpose.
- Every invocation is reported to a `ToolAuditSink`; the only adapter is in memory. A failing sink
  does not block a read; state-changing tools will have to fail closed, which is why they are
  refused by the registry until approval and a persistent audit trail exist.

## 13. Testing strategy

- A scripted fake `LanguageModel` drives the orchestrator deterministically; no network in tests.
- Per tool: argument validation, authorization denial, mapping of module errors, evidence refs.
- Orchestrator: step/time limits, unknown tool, invalid arguments, stop after a failed state
  change, citation of evidence not read in the turn is rejected.
- Approval: execute-once, hash mismatch refused, expiry, re-authorization at execution, rejection.
- Audit: intent written before effect, no action when the audit write fails, redaction.
- Architecture: a test that every registered tool declares an effect and a permission; the lint
  rule keeps the assistant from importing module internals.

## 14. Open questions

- Which model and provider, and how the model identifier is pinned and audited (adapter detail).
- Who may approve which action (roles; Q5) and the manager cost threshold (Q1).
- Retention and access rules for conversations and the audit trail (personal data).
- Whether the assistant answers in the user's language only or follows a configured locale.
- **Permission intersection (security review 2026-12-08, M3).** The registry checks the tool's
  permission against `CallerContext.permissions` as given; nothing yet computes them as the
  intersection of the human's permissions and the assistant's allowlist (§5). Whoever builds the
  `CallerContext` for the assistant (with authentication) must do it, and a test must show the
  assistant cannot exceed the human it acts for.
- **Tenant scoping (security review 2026-12-08, M3).** Tools read any order, shipment or occurrence
  by id. When the system gains tenants (shippers, sellers), tools must filter by the human's tenant
  so the model cannot read another tenant's data by guessing or being fed an id.
