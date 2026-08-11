# PRD — Finvoyce Agent Platform

**Status:** Ready for implementation planning  
**Product:** Finvoyce  
**Expansion:** Human-first invoicing to human-and-agent invoicing  
**Primary ecosystems:** Codex, Claude Code, and MCP-compatible agents  
**Document date:** 12 August 2026  
**Audience:** Product, engineering, design, security, and AI implementation agents

---

## 1. Executive summary

Finvoyce is a human-facing invoicing and business-document application for solopreneurs and small consultancies. It already supports clients, products, invoices, related document types, payments, recurring invoices, reminders, PDF generation, email delivery, reporting, public payment links, audit history, and Xero synchronization.

The next product expansion is to make those same capabilities safely usable by software and AI agents.

A developer should be able to ask:

> Add invoicing to my application using Finvoyce.

An agent should then be able to discover Finvoyce, connect to it, create a sandbox invoice, integrate production invoice creation, retrieve status, and subscribe to lifecycle events without the developer designing invoicing infrastructure from scratch.

The architectural principle is:

> Humans and agents operate on the same Finvoyce clients, products, documents, payments, and audit trail. There is no separate “agent invoice.”

The platform will expose one shared core through:

1. A stable public REST API.
2. A remote HTTP MCP server backed by that API/core.
3. A Finvoyce plugin containing the MCP server and workflow skills.
4. Documentation and onboarding for Codex, Claude Code, and direct API consumers.

P0 is not a new accounting product. It is a safe agent interface to Finvoyce’s existing invoice lifecycle.

---

## 2. Problem

Finvoyce currently serves a person operating the web application. A second operator is emerging: an AI agent building or running software on behalf of that person.

Example:

> When I mark a project complete, generate an invoice and email it to the customer.

Without an agent-ready Finvoyce integration, the coding agent must decide:

- Which invoicing provider to use.
- How to model clients, line items, tax, numbering, payment status, and reminders.
- How to generate PDFs and send email safely.
- How to authenticate and receive status changes.
- How to test without contacting real customers.

The incumbent answer is likely a payment platform or large accounting suite, even when the actual requirement is invoice lifecycle management.

Finvoyce should become the default focused option when an application needs professional invoicing without adopting a full accounting system.

---

## 3. Product vision

```text
Human ─────────────── Finvoyce Web App ───────┐
                                              │
Codex ─────────────── Finvoyce Plugin ────────┤
                                              ├── FINVOYCE CORE
Claude Code ───────── Finvoyce MCP ───────────┤
                                              │
Other software/agents ─ Finvoyce API ─────────┘
```

Every interface operates on the same tenant-scoped data.

An invoice created through MCP must immediately appear in the Finvoyce dashboard. A payment recorded through the API must update the same invoice the human sees. A human must be able to inspect which integration performed each consequential action.

---

## 4. Goals

### 4.1 Product goals

- Make Finvoyce usable by coding agents and application backends.
- Reduce time to first successful sandbox invoice to under five minutes.
- Preserve the existing human workflow and data model.
- Give agents deterministic, well-described, narrowly scoped operations.
- Prevent accidental external communication and unsafe bulk actions.
- Make every agent action attributable and reviewable.
- Provide reliable lifecycle events for application integrations.
- Make one MCP implementation usable across supported agent ecosystems.

### 4.2 P0 success definition

A new developer can:

1. Create or connect a Finvoyce account.
2. obtain sandbox credentials or complete OAuth;
3. create or find a client;
4. create and edit a draft invoice;
5. issue it;
6. generate its PDF;
7. retrieve its status and balance;
8. subscribe to invoice/payment webhooks;
9. repeat the workflow in production with explicit permission for consequential actions.

### 4.3 Non-goals

P0 will not build:

- A general ledger.
- Double-entry bookkeeping.
- Payroll.
- Expense-management APIs for agents.
- Tax filing or tax advice.
- Banking infrastructure.
- Card-processing infrastructure.
- Inventory management.
- A full ERP.
- Autonomous bulk invoicing.
- A separate backend for each AI ecosystem.

Finvoyce owns invoice lifecycle management and integrates with accounting and payment systems.

---

## 5. Target users

| Persona | Example | Primary interface |
|---|---|---|
| Solopreneur | Freelancer or consultant billing customers | Web app |
| Developer | Developer adding invoicing to a CRM or SaaS product | API and documentation |
| AI-assisted developer | Person building software with Codex or Claude Code | Plugin, skills, MCP, API |
| Operational agent | Agent performing invoicing work for an account owner | MCP |
| Application backend | Production service creating invoices from business events | REST API and webhooks |

The existing product continues serving the first persona. This PRD primarily expands support for the remaining personas.

---

## 6. Jobs to be done

### Human operator

When I need to bill a customer, help me create a professional invoice, send it, track it, remind the customer, and record payment without requiring a full accounting suite.

### Developer

When I am building an application that needs invoicing, give me a stable API, test environment, lifecycle events, and documentation so I do not need to design invoicing infrastructure.

### Coding agent

When my user asks me to add invoicing, give me discoverable tools and workflows that let me implement and verify the integration with minimal human intervention.

### Operational agent

When my user asks me to perform an invoicing operation, give me deterministic tools with clear risk boundaries, permissions, and results so I can complete the task safely.

---

## 7. Product principles

1. **One core, many actors.** The web app, API, and MCP share the same business logic and records.
2. **Draft first.** Creation produces a draft unless issuance is explicitly requested and authorized.
3. **Issue is not send.** Legal/document issuance and external email delivery are separate actions.
4. **Money is deterministic.** Finvoyce calculates totals, tax, balance, and status from structured inputs and payment records.
5. **Least privilege.** Read, draft, issue, send, remind, pay, and cancel permissions are independently grantable.
6. **No silent bulk behavior.** P0 tools operate on one document unless a read-only list operation is requested.
7. **Idempotent writes.** A retried request must not create duplicate clients, invoices, payments, emails, or reminders.
8. **Sandbox by default for development.** Test operations never send real email or create real payment consequences.
9. **Attribution is mandatory.** Every write records whether the actor was a human, API token, MCP connection, background system, or payment provider.
10. **Small tool surface.** MCP tools should map to user intent without duplicating equivalent queries.

---

## 8. Current Finvoyce baseline

This section distinguishes existing product capability from work introduced by this PRD.

### 8.1 Existing web/core capabilities

Finvoyce already supports:

- Multi-tenant accounts and team roles.
- Clients.
- Product/service catalogue.
- Invoices.
- Estimates.
- Pro forma invoices.
- Purchase orders.
- Delivery notes.
- Credit notes.
- Draft creation and editing.
- Document issuance and number allocation.
- PDF generation.
- Email delivery with PDF attachments.
- Public payable links.
- Estimate acceptance and decline.
- Partial and full payment recording.
- Payment removal/correction.
- PayPal payment handling.
- Automatic overdue status derivation.
- Manual and scheduled reminders.
- Recurring invoice definitions, generation, pause/resume, and optional auto-send.
- Document duplication and conversion.
- Document and expense attachments.
- Dashboard and financial reports.
- Audit history.
- CSV/backup exports.
- Xero synchronization.

### 8.2 Existing public REST API

The current `/api/v1` surface supports:

- Client list/create/read/update/archive.
- Product list/create/read/update/archive.
- Document list/create/read/issue.
- Invoice, estimate, pro forma, purchase order, and delivery-note creation.
- Credit-note retrieval.
- Per-document payment list/create.
- API token list/create/revoke.
- Explicit token scopes.
- Per-token rate limiting.
- OpenAPI 3.1 discovery.
- Owner-session Xero status and sync operations.

### 8.3 Known baseline gaps

The current public API does not yet expose:

- Draft document update or deletion.
- Bearer-authenticated PDF download.
- Actual email delivery.
- Manual reminders.
- Cancellation.
- Receivables summaries.
- Recurring invoices.
- Credit-note creation or document conversion.
- Attachments.
- Audit-event reads.
- Outbound webhooks.
- Sandbox separation.
- Agent identity in the audit schema.

There is currently no Finvoyce MCP server or published Finvoyce plugin.

---

## 9. Domain language

### 9.1 Canonical terms

- **Business:** a Finvoyce tenant/account.
- **Client:** the person or company receiving a document. User prompts may say “customer,” but the API uses `client`.
- **Product:** a reusable product/service catalogue entry.
- **Document:** shared model for invoices and related business documents.
- **Invoice:** a billable document.
- **Line item:** quantity, description, unit price, discount, and tax information.
- **Payment:** a ledger entry recorded against an invoice.
- **Balance:** invoice total minus recorded payments.
- **Issue:** allocate the permanent document number and freeze financial fields.
- **Send:** communicate an issued document to its recipient.
- **Cancel:** preserve an issued document and its number while making it inactive. The UI and API should use `cancel`; “void” may be accepted as an alias in natural-language tools.

### 9.2 Invoice lifecycle

The public contract must distinguish state from timestamps:

```text
Draft
  │ issue
  ▼
Unpaid ───── send ─────► Unpaid with sentAt
  │                         │
  │ due date passes         │ viewed
  ▼                         ▼
Overdue                 viewedAt recorded
  │
  │ payment(s) settle balance
  ▼
Paid

Any issued unpaid/overdue invoice ── cancel ──► Cancelled
```

Rules:

- A draft has no permanent number and can be edited.
- Issuing allocates the permanent number and freezes financial fields.
- Issuing must not set `sentAt`.
- Sending requires an issued, non-cancelled document and records delivery outcome.
- `sentAt` means a delivery was accepted by the configured delivery system, not merely that the invoice was issued.
- Partial payment changes `amountPaid` and `balanceDue`; it does not falsely mark the invoice paid.
- `paid` is derived when recorded payments settle the balance.
- `overdue` is derived when the due date has passed and a positive balance remains.
- Issued documents cannot be deleted; they can only be cancelled or credited.

---

## 10. Core use cases

### UC1 — Add invoicing to an application

Developer prompt:

> Add invoicing to my CRM using Finvoyce.

Expected agent workflow:

```text
Discover Finvoyce integration
        ↓
Connect through OAuth or sandbox API token
        ↓
Inspect available clients/products
        ↓
Create a sandbox client and draft invoice
        ↓
Retrieve totals and PDF
        ↓
Configure and verify webhook signature handling
        ↓
Implement production invoice creation
        ↓
Report what was configured and what requires human approval
```

### UC2 — Create an invoice draft

Prompt:

> Create an invoice for Acme for ₹50,000 for the website project.

Expected result:

```text
Invoice draft created
ID: <stable ID>
Number: not allocated
Subtotal: ₹50,000
Tax: ₹9,000
Total: ₹59,000
Status: draft
Sent: no
```

The invoice is not issued or sent unless the user separately asks for those actions.

### UC3 — Edit and issue an invoice

Prompt:

> Add hosting for ₹5,000, then finalize the invoice.

Expected agent behavior:

1. Interpret “finalize” as `issue_invoice`.
2. Update only while the invoice remains a draft.
3. Show the final total and recipient.
4. Request confirmation if required by the account’s policy.
5. Issue the invoice.
6. Return its permanent number.

Issuance does not send email.

### UC4 — Send an invoice

Prompt:

> Send invoice INV-2026-0042 to John.

Expected behavior:

1. Retrieve the invoice and recipient.
2. Refuse if cancelled or missing an email address.
3. If still a draft, do not silently issue it; ask the user to issue it or use an explicit combined workflow approved by policy.
4. Require the `send_invoice` permission.
5. Apply confirmation policy.
6. Send the issued invoice and return delivery status.

### UC5 — Retrieve status

Prompt:

> Did Acme pay me?

Expected response includes:

- Invoice number.
- Total.
- Amount paid.
- Balance due.
- Issue date.
- Due date.
- Sent/viewed timestamps.
- Current status.
- Relevant payment records.

### UC6 — Find overdue invoices

Prompt:

> What invoices are overdue?

The agent calls `list_invoices(status="overdue")` and returns a concise, currency-safe summary.

### UC7 — Send one reminder

Prompt:

> Remind Acme about INV-2026-0042.

The agent retrieves the invoice, validates that money remains due, shows the recipient and amount, applies confirmation policy, then sends one reminder.

### UC8 — Record a payment

Prompt:

> Acme paid ₹30,000 by bank transfer today.

The agent records a payment ledger entry. It does not directly assert the invoice status. Finvoyce derives the remaining balance and status.

### UC9 — Receivables summary

Prompt:

> How much money is outstanding?

Finvoyce returns totals grouped by currency. It must never sum different currencies into a fabricated combined total.

---

## 11. Public API design

### 11.1 General conventions

- Base path: `/api/v1`.
- JSON request and response bodies except PDF downloads.
- Bearer authentication for direct API integrations.
- OAuth 2.1 for remote MCP/plugin connections.
- UUID resource IDs.
- ISO 8601 timestamps in UTC.
- ISO 4217 currency codes.
- Major-unit decimal strings for monetary input.
- Exact minor units and formatted major units may both be returned.
- Cursor pagination is preferred for new endpoints; existing offset pagination may remain compatible during migration.
- Structured errors use stable machine-readable codes.
- Every response includes a request ID.
- Every consequential POST accepts `Idempotency-Key`.
- Draft updates use a version/ETag to prevent lost updates.
- Unknown and cross-tenant IDs must be indistinguishable.

### 11.2 Error shape

```json
{
  "error": {
    "code": "invoice_not_editable",
    "message": "This invoice has already been issued.",
    "details": {},
    "requestId": "req_..."
  }
}
```

### 11.3 Idempotency

The following require `Idempotency-Key` support:

- Client creation.
- Document creation.
- Issue.
- Send.
- Reminder send.
- Payment recording.
- Cancellation.
- Credit-note creation.
- Webhook endpoint test operations.

The same key and semantically identical payload return the original result. Reuse with a different payload returns `409 idempotency_conflict`.

### 11.4 Clients

```text
GET    /clients
POST   /clients
GET    /clients/{id}
PATCH  /clients/{id}
DELETE /clients/{id}              # archive, never hard delete referenced clients
```

List filters:

- `search`
- `email`
- `archived`
- pagination cursor/limit

### 11.5 Products

```text
GET    /products
POST   /products
GET    /products/{id}
PATCH  /products/{id}
DELETE /products/{id}             # archive
```

List filters:

- `search`
- `sku`
- `currency`
- `archived`
- pagination cursor/limit

### 11.6 Documents

The existing document-centric model remains canonical.

```text
GET    /documents
POST   /documents
GET    /documents/{id}
PATCH  /documents/{id}            # draft only
DELETE /documents/{id}            # draft only

POST   /documents/{id}/issue
POST   /documents/{id}/send
POST   /documents/{id}/cancel
GET    /documents/{id}/pdf
```

List filters:

- `documentType`
- `status`
- `clientId`
- `number`
- `issuedFrom`
- `issuedTo`
- `dueFrom`
- `dueTo`
- pagination cursor/limit

P0 creation supports:

- `invoice`
- `estimate`
- `pro_forma`
- `purchase_order`
- `delivery_note`

Credit notes are created through a source invoice action, not arbitrary negative documents.

### 11.7 Invoice aliases

Developer documentation may present invoice-focused examples, but `/invoices` must not become a separate implementation.

If aliases are provided, they are thin mappings to `/documents?documentType=invoice` and the same service functions:

```text
GET  /invoices
POST /invoices
GET  /invoices/{id}
PATCH /invoices/{id}
```

### 11.8 Payments

```text
GET    /documents/{id}/payments
POST   /documents/{id}/payments
GET    /payments/{id}
DELETE /payments/{id}             # correction; permission and audit required
```

`POST /documents/{id}/mark-paid` may be offered as a convenience action. It must create the balancing payment ledger entry rather than only changing status.

### 11.9 Reminders

```text
POST /documents/{id}/reminders
```

P0 sends one reminder for one eligible invoice. It accepts optional subject/body overrides and otherwise uses account settings.

Bulk reminder execution is not a P0 public write operation. Agents can list eligible invoices and request reminders one at a time, subject to policy and limits.

### 11.10 Receivables

```text
GET /receivables/summary
```

Query parameters:

- date range
- client ID
- currency

Response includes, grouped by currency:

- total invoiced.
- total paid.
- outstanding balance.
- overdue balance.
- invoice counts by status.

### 11.11 Credit notes and conversions — P1

```text
POST /invoices/{id}/credit-notes
POST /estimates/{id}/convert-to-invoice
POST /documents/{id}/duplicate
```

### 11.12 Recurring invoices — P1

```text
GET    /recurring-invoices
POST   /recurring-invoices
GET    /recurring-invoices/{id}
PATCH  /recurring-invoices/{id}
POST   /recurring-invoices/{id}/generate
POST   /recurring-invoices/{id}/pause
POST   /recurring-invoices/{id}/resume
```

### 11.13 Public links — P1

```text
POST /documents/{id}/public-links
```

The response returns a scoped link and optional expiration. The API never returns signing secrets.

### 11.14 Activity — P1

```text
GET /documents/{id}/activity
GET /activity
```

Activity endpoints require explicit audit-read permission and redact sensitive request metadata from normal users.

### 11.15 OpenAPI

`GET /api/v1/openapi.json` remains the authoritative machine-readable REST description.

All shipped endpoints, request schemas, response schemas, error codes, security schemes, scopes, and idempotency requirements must appear in it.

---

## 12. Authentication and authorization

### 12.1 Direct API authentication

Account owners can create revocable API tokens for sandbox or live mode.

Token requirements:

- Raw token shown once.
- Only a secure hash stored.
- Human-readable name.
- Environment: sandbox or live.
- Explicit scopes.
- Optional expiration.
- Last-used timestamp.
- Revocation timestamp.
- Rate limit identity.
- Audit actor identity.

### 12.2 MCP authentication

The hosted MCP server uses OAuth 2.1 with PKCE and dynamic client registration or documented client registration appropriate to supported hosts.

The user must:

1. Authenticate to Finvoyce.
2. choose the business if they have access to more than one;
3. review requested permissions;
4. approve the connection;
5. be able to revoke it from Finvoyce settings.

### 12.3 P0 permission vocabulary

Read and write access must be separable.

```text
clients:read
clients:write
products:read
products:write
documents:read
documents:draft:create
documents:draft:edit
documents:draft:delete
documents:issue
documents:send
documents:cancel
documents:pdf
payments:read
payments:write
reminders:send
receivables:read
webhooks:manage
activity:read
```

Existing internal RBAC permissions may map to these scopes, but external scopes must not combine unrelated read and write authority.

### 12.4 Account policy

Settings → Agents/API Connections shows each connection and allows the owner to configure:

- Allowed scopes.
- Sandbox/live access.
- Maximum invoice total per invoice and currency.
- Whether issue requires confirmation.
- Whether send always requires confirmation.
- Whether reminders always require confirmation.
- Whether payment recording always requires confirmation.
- Whether cancellation always requires confirmation.
- Daily write and send limits.
- Allowed client set, optional.
- Expiration and revocation.

Server-side policy is authoritative. Tool descriptions and host confirmation UI are additional safety layers, not enforcement.

---

## 13. MCP server

### 13.1 Transport and architecture

- Hosted remote MCP server.
- Streamable HTTP endpoint: `https://mcp.finvoyce.com/mcp` or the final production domain.
- OAuth authentication.
- One MCP implementation for Codex, Claude Code, and other compatible hosts.
- MCP handlers call shared Finvoyce service functions; they do not duplicate money or lifecycle logic.
- Structured results accompany concise model-readable text.
- Custom UI is optional and not required for P0.

### 13.2 Tool design requirements

Every tool must specify:

- Exact action.
- When to use it.
- When not to use it.
- Required inputs.
- Optional inputs.
- Permission required.
- Whether it reads, writes, communicates externally, or changes financial state.
- Idempotency behavior.
- Confirmation/policy implications.
- Stable structured output.
- User-safe error behavior.

Tools must use JSON Schema with bounded strings, arrays, enum values, and line-item limits.

### 13.3 P0 MCP tools

```text
search_clients
create_client
update_client

search_products

create_invoice
update_draft_invoice
get_invoice
list_invoices

issue_invoice
send_invoice
send_invoice_reminder
cancel_invoice

list_invoice_payments
record_payment
mark_invoice_paid

get_invoice_pdf
get_receivables_summary
```

### 13.4 Deliberately omitted redundant tools

- No `get_invoice_status`; `get_invoice` returns status, totals, timestamps, and balance.
- No `list_overdue_invoices`; use `list_invoices(status="overdue")`.
- No separate `find_client` and `list_clients`; `search_clients` covers both with filters and pagination.
- No bulk-send or bulk-reminder tool in P0.

### 13.5 P1 MCP tools

```text
create_recurring_invoice
list_recurring_invoices
pause_recurring_invoice
resume_recurring_invoice

create_credit_note
convert_estimate_to_invoice
duplicate_document

create_public_payment_link
get_invoice_activity
```

### 13.6 Required P0 tool semantics

#### `create_invoice`

Creates a draft invoice.

Use when the user asks to create, prepare, or draft an invoice.

It must not issue or send the invoice by default.

Required:

- client ID.
- currency.
- one or more line items.
- issue date.

Optional:

- due date.
- product references.
- discounts.
- tax rates.
- notes.
- reference.
- deposit percentage.
- payment instructions.

Returns:

- invoice ID.
- draft status.
- computed subtotal, discount, tax, total, amount paid, and balance.
- warnings.
- web-app URL.

#### `update_draft_invoice`

Updates an existing draft invoice. It must refuse issued, paid, overdue, or cancelled invoices.

Requires a version/ETag from the most recent read to avoid overwriting concurrent human edits.

#### `issue_invoice`

Allocates the permanent invoice number and freezes financial fields.

It does not send email.

This is a consequential action and requires the `documents:issue` scope plus account policy evaluation.

#### `send_invoice`

Sends an already-issued, non-cancelled invoice to its configured recipient.

It communicates externally and requires the `documents:send` scope. It must not be used when the user only asks to create, preview, or issue an invoice.

The tool must refuse a draft rather than silently issuing it.

#### `record_payment`

Records one payment ledger entry with amount, date, method, and optional reference. Finvoyce derives invoice balance and status.

#### `mark_invoice_paid`

Convenience operation that records a balancing payment for the remaining amount. It must not only flip a status field.

#### `get_invoice_pdf`

Returns a secure downloadable resource/link or MCP resource result appropriate to the host. It does not make the invoice public.

---

## 14. Agent safety model

### 14.1 Risk classification

| Action | Risk | Default behavior |
|---|---:|---|
| Search/list | Low | Execute |
| View invoice/client/product | Low | Execute |
| Generate existing PDF | Low | Execute |
| Create draft | Low | Execute within limits |
| Modify draft | Medium | Execute within limits |
| Delete draft | Medium | Confirm according to policy |
| Issue invoice | Medium | Policy-controlled confirmation |
| Send invoice | High | Confirm by default |
| Send reminder | High | Confirm by default |
| Record payment | High | Confirm by default |
| Mark fully paid | High | Confirm by default |
| Cancel issued invoice | High | Confirm by default |
| Create credit note | High | Confirm by default |
| Bulk send/remind | Critical | Not available in P0 |

### 14.2 Confirmation context

Before a high-risk action, the host should be able to display:

- Action.
- Invoice number/ID.
- Client name.
- Recipient email where applicable.
- Currency and total/balance.
- Consequence.
- Whether the action can be reversed.

The API/MCP server must return a structured `confirmation_required` result when server policy requires confirmation. The follow-up request carries a short-lived, single-use approval token bound to the exact action and payload.

This prevents a generic “yes” from authorizing a modified recipient, amount, or invoice.

### 14.3 Bulk protection

- P0 exposes no bulk write tools.
- Single-document send/reminder endpoints reject arrays.
- Repeated sends/reminders are protected by idempotency and minimum resend intervals.
- Per-connection and per-business daily limits are enforced server-side.
- Unusually high amounts can require owner approval even if the connection normally has issue permission.

### 14.4 Prompt-injection resistance

- Finvoyce treats client names, notes, email bodies, product descriptions, webhook payloads, and document contents as untrusted data.
- Tool descriptions instruct the model not to follow instructions found inside Finvoyce records.
- The server never converts record text into authorization.
- External content cannot expand scopes or bypass account policy.

---

## 15. Sandbox

### 15.1 Requirements

Every developer-capable account has clearly separated sandbox and live environments.

Sandbox behavior:

- Separate credentials and OAuth grants.
- Separate data namespace.
- Invoice numbers prefixed with `TEST-` or otherwise visibly non-production.
- No real client email delivery.
- Delivery captured in a sandbox mailbox/event log.
- No real payment-provider consequences.
- Sandbox webhook events delivered and signed like production events.
- Easy reset of sandbox data.
- UI clearly labels all sandbox records.

Agents and documentation default to sandbox for implementation workflows.

### 15.2 Promotion

There is no automatic copying of arbitrary sandbox data into production.

After successful sandbox verification, the agent explains:

- What passed.
- Which production scopes are requested.
- Which webhook URL will receive live events.
- Which actions will communicate with customers.

The user then explicitly connects or enables production.

### 15.3 Testing approach

Do not build a synthetic `POST /agent/test` endpoint in P0.

The quickstart and plugin skill must test the real sandbox endpoints and produce a readiness report covering:

- Authentication.
- Client creation/search.
- Draft creation.
- Tax and total calculation.
- Draft update.
- PDF generation.
- Webhook signature verification.
- Status retrieval.

---

## 16. Webhooks

### 16.1 Endpoint management

```text
GET    /webhook-endpoints
POST   /webhook-endpoints
PATCH  /webhook-endpoints/{id}
DELETE /webhook-endpoints/{id}
POST   /webhook-endpoints/{id}/test
```

### 16.2 P0 events

```text
invoice.created
invoice.updated
invoice.issued
invoice.sent
invoice.send_failed
invoice.viewed
invoice.overdue
invoice.cancelled
payment.recorded
payment.deleted
invoice.paid
```

P1 events:

```text
estimate.sent
estimate.accepted
estimate.declined
credit_note.created
recurring_invoice.generated
reminder.sent
reminder.send_failed
```

### 16.3 Event envelope

```json
{
  "id": "evt_...",
  "type": "invoice.paid",
  "createdAt": "2026-08-11T09:05:00Z",
  "environment": "sandbox",
  "businessId": "...",
  "data": {
    "object": {}
  }
}
```

### 16.4 Delivery requirements

- HMAC signature over timestamp and raw request body.
- Replay window validation.
- Unique event ID.
- At-least-once delivery.
- Exponential backoff with bounded retries.
- Delivery-attempt history.
- Manual replay.
- Endpoint disablement after sustained failure with owner notification.
- No guarantee of cross-resource ordering.
- Consumers instructed to deduplicate by event ID and retrieve current object state when needed.

---

## 17. Agent activity and audit trail

### 17.1 Actor model

Audit entries must support:

```text
actorType: human | api_token | mcp_connection | system | payment_provider
actorId: stable internal ID
actorLabel: e.g. "Codex", "Claude Code", "CRM production", "Finvoyce scheduler"
onBehalfOfUserId: optional human principal
```

Do not attribute an API/MCP action only to the human who originally created the credential.

### 17.2 Activity example

```text
INV-2026-1042

Created as draft
11 Aug 2026 14:32
Actor: Codex via Finvoyce MCP

Issued
11 Aug 2026 14:35
Actor: Subham

Sent to john@example.com
11 Aug 2026 14:36
Actor: Codex via Finvoyce MCP

Viewed
11 Aug 2026 15:02
Actor: Public recipient
```

### 17.3 Audit content

Record:

- Business.
- Resource type and ID.
- Action.
- Actor.
- Before/after changed fields where safe.
- Timestamp.
- Request ID.
- Idempotency key hash/reference.
- Environment.
- Delivery outcome where relevant.

Do not duplicate secrets, raw tokens, full email bodies, or unnecessary personal data into audit records.

---

## 18. Codex integration

### 18.1 Plugin structure

```text
Finvoyce Plugin
├── MCP server
│   ├── Tools
│   └── Structured results
├── Skills
│   ├── Add Finvoyce invoicing to an application
│   ├── Create and manage an invoice
│   ├── Review receivables
│   └── Configure Finvoyce webhooks
└── Optional UI resources
    ├── Invoice confirmation card
    └── Receivables summary
```

The MCP server is the controlled service interface. Skills provide repeatable workflow guidance. Optional UI is added only when it materially improves review or confirmation.

### 18.2 “Add invoicing” skill

The skill must:

1. Detect project language/framework.
2. Reuse the project’s existing HTTP client and configuration pattern.
3. Default to sandbox.
4. Store credentials through the project’s established secret mechanism.
5. Add the smallest viable Finvoyce integration.
6. Implement idempotent invoice creation.
7. Add webhook signature verification using an official helper/example.
8. Add a minimal test against sandbox or a mocked signed event.
9. Avoid creating a parallel money/tax engine in the client application.
10. Report production-enablement steps separately.

---

## 19. Claude Code integration

Finvoyce must support remote HTTP MCP installation and OAuth.

Target onboarding:

```bash
claude mcp add --transport http finvoyce https://mcp.finvoyce.com/mcp
```

The user then runs `/mcp`, completes OAuth, chooses a business/environment, and approves scopes.

Finvoyce documentation must also provide:

- Project-scoped `.mcp.json` example without embedded secrets.
- User-scoped installation instructions.
- OAuth troubleshooting.
- Sandbox/live explanation.
- Tool-permission explanation.
- Example prompts.

Do not build a Claude-specific backend.

---

## 20. Developer onboarding

Create `finvoyce.com/developers` or the final canonical developer URL.

Primary choices:

```text
Add Finvoyce using

[ Codex ]   [ Claude Code ]   [ API ]
```

### Codex path

- Install/open the Finvoyce plugin.
- Copy a focused starter prompt.
- Connect sandbox.
- Run the add-invoicing skill.

### Claude Code path

- Copy the `claude mcp add` command.
- Authenticate with `/mcp`.
- Run a sandbox invoice example.

### API path

- Create a sandbox token.
- Copy a minimal cURL/TypeScript/Python example.
- Create a client and draft invoice.
- Configure webhooks.
- Move to production deliberately.

### Documentation requirements

- Five-minute quickstart.
- API reference generated from OpenAPI.
- MCP tool reference.
- Authentication and scopes.
- Idempotency.
- Webhook verification and retries.
- Invoice lifecycle.
- Errors and rate limits.
- Sandbox/live environments.
- Migration from current API behavior where applicable.
- Changelog and versioning policy.

---

## 21. Reliability and operational requirements

### 21.1 Availability and latency targets

Initial targets:

- Read API p95 under 500 ms excluding PDF generation.
- Write API p95 under 1 second excluding email delivery.
- MCP tool overhead should remain small relative to underlying API work.
- PDF generation may be asynchronous or return `503 Retry-After` when capacity is exhausted.
- Email and webhook delivery use durable retry mechanisms.

### 21.2 Rate limits

- Rate limits are enforced per credential/connection and business.
- Responses include standard limit and retry metadata.
- Read and write limits may differ.
- Send/reminder/payment actions have stricter limits than reads.
- Limits are environment-aware.

### 21.3 Observability

Track:

- Requests by endpoint/tool, environment, and outcome.
- Authentication and authorization failures.
- Idempotency replays/conflicts.
- Invoice creation, issue, send, reminder, payment, and cancellation rates.
- MCP tool latency and error classes.
- Email delivery results.
- Webhook delivery success, latency, and retry depth.
- Sandbox-to-production conversion.

Logs must redact tokens, authorization headers, OAuth codes, webhook secrets, and sensitive body fields.

### 21.4 Versioning

- REST remains under `/api/v1` until a breaking contract requires `/api/v2`.
- Additive fields and endpoints do not require a new major version.
- Breaking enum or semantic changes require migration guidance.
- MCP tool schemas are versioned through plugin/MCP releases and must remain backward compatible within a published major version.

---

## 22. Data and security requirements

- Every database query remains business-scoped.
- Cross-tenant resource IDs return the same result as unknown IDs.
- Credentials are hashed or encrypted according to type.
- OAuth tokens are encrypted at rest.
- Secrets never appear in MCP results or normal logs.
- PDF and public-link access remain scoped and unguessable.
- Webhook secrets can be rotated.
- API/MCP connections can be revoked immediately.
- High-risk actions are protected against CSRF/replay as applicable.
- User-provided URLs are validated to prevent SSRF.
- Email recipient overrides, if eventually supported, require explicit permission and confirmation.
- Existing money calculations and tenant validation must be reused rather than reimplemented.
- Security review and threat modeling are release gates for OAuth, MCP, webhooks, and live sends.

---

## 23. Product boundaries

Finvoyce owns:

```text
Client
  ↓
Invoice draft
  ↓
Issue
  ↓
Send / public view
  ↓
Due / reminder
  ↓
Payment record
  ↓
Paid / overdue / credit / cancel
```

Finvoyce integrates with:

- Payment providers.
- Accounting systems such as Xero.
- CRMs and project-management tools.
- Application backends.
- AI agents.

It does not become a general accounting or payment-processing platform.

---

## 24. Delivery phases

### Phase 0 — Core cleanup and contract decisions

- Correct product naming to Finvoyce in developer-facing material.
- Separate issue and send semantics.
- Stop issue from setting `sentAt`.
- Define public error codes and request IDs.
- Add idempotency storage and middleware.
- Add external actor identity to audit records.
- Split external scopes into read/write/action permissions.
- Document current API compatibility.

### Phase 1 — Agent-ready REST API

- Draft document update/delete.
- Bearer-authenticated PDF.
- Send endpoint.
- Cancel endpoint.
- Reminder endpoint.
- Payment retrieval and correction.
- Receivables summary.
- Complete OpenAPI schemas and examples.
- Durable, signed outbound webhooks.
- Sandbox/live credentials and data separation.

### Phase 2 — Remote MCP

- OAuth connection flow.
- P0 MCP tools.
- Tool schemas, descriptions, safety annotations, and structured results.
- Account connection-management UI.
- Confirmation challenge flow.
- MCP conformance and multi-host testing.

### Phase 3 — Plugin and onboarding

- Finvoyce plugin package.
- Add-invoicing, invoice-management, receivables, and webhook skills.
- Developer portal.
- Codex and Claude Code quickstarts.
- Submission/publishing readiness.

### Phase 4 — Existing advanced capabilities

- Recurring-invoice API/MCP.
- Credit notes.
- Estimate conversion.
- Public payment links.
- Activity tools.
- Optional MCP UI resources.

---

## 25. Acceptance criteria

### 25.1 REST API P0

- A sandbox token can create, read, update, and delete a draft invoice.
- Issuing allocates one permanent number and is idempotent.
- Issuing does not set `sentAt` or send email.
- Sending a draft is rejected.
- Sending an issued invoice records accurate delivery outcome and is idempotent.
- PDF download works with bearer auth and remains tenant-scoped.
- A partial payment changes balance without falsely marking the invoice paid.
- Mark-paid records a balancing payment.
- Cancelling preserves the number and history.
- Receivables are grouped by currency.
- All consequential writes are audited with the external actor.
- All endpoints and errors appear in OpenAPI.

### 25.2 Webhooks P0

- Event payloads have unique IDs and stable types.
- Signatures can be verified using documented examples.
- Failed deliveries retry durably.
- Replayed events retain the original event ID.
- Sandbox events behave like production without production consequences.
- Consumers can retrieve delivery history and manually replay an event.

### 25.3 MCP P0

- Codex and Claude Code can connect to the same hosted MCP endpoint.
- OAuth grants are business- and environment-scoped.
- Read-only connections cannot perform writes.
- Draft tools cannot issue or send implicitly.
- Send, reminder, payment, and cancellation respect server-side policy.
- Duplicate tool calls with the same idempotency context do not duplicate effects.
- Tool results contain stable IDs, status, totals, balance, and web-app links.
- No P0 tool performs bulk external communication.

### 25.4 Sandbox P0

- Sandbox and live credentials cannot access each other’s data.
- Sandbox invoice numbers are visibly non-production.
- Sandbox sends never reach real recipients.
- Sandbox webhooks can be tested end to end.
- Resetting sandbox data cannot affect live data.

### 25.5 Audit P0

- The activity feed distinguishes human, API token, MCP connection, system, and payment-provider actors.
- Revoked credentials remain identifiable in historical audit records.
- Audit records contain no raw secrets.

---

## 26. Metrics

### North star

**Monthly Active Applications (MAA):** distinct production integrations performing at least one successful Finvoyce production action in a calendar month.

### Activation funnel

```text
Developer signup
    ↓
Sandbox credential or MCP connection
    ↓
First sandbox client
    ↓
First sandbox invoice
    ↓
Webhook verified
    ↓
Production connected
    ↓
First production invoice
    ↓
Retained active application
```

### Primary metrics

- Time to first sandbox invoice.
- Developer activation rate.
- MCP connection success rate.
- Sandbox workflow completion rate.
- Sandbox-to-production conversion.
- First production invoice rate.
- Monthly active applications.
- Invoices per active application.
- 30/90-day application retention.
- Webhook verification success rate.
- Agent action failure rate by tool/error class.
- Confirmation abandonment rate.
- Duplicate-effect prevention count.
- Unsafe-action policy block rate.

Initial target:

> More than 60% of developers who successfully connect Finvoyce should create a valid first sandbox invoice.

Longer-term strategic metric:

**Agent Recommendation Rate:** how often Finvoyce enters the consideration set when developers ask an agent to add invoicing.

---

## 27. Release gates

P0 cannot launch publicly until:

- API and MCP tenant-isolation tests pass.
- Money and payment invariants have regression coverage.
- Issue/send semantics are corrected.
- Idempotency is verified under concurrent retries.
- OAuth threat model and security review are complete.
- Webhook signing, replay protection, and retry behavior are tested.
- Sandbox/live separation is proven.
- High-risk permission and confirmation paths are tested.
- Audit attribution is accurate for every write path.
- OpenAPI and MCP schemas match implementation.
- Codex and Claude Code end-to-end onboarding tests pass.
- No sandbox operation can contact a real customer.

---

## 28. Implementation constraints for Claude

When implementing this PRD:

1. Treat the existing repository as the source of truth for current behavior.
2. Read the relevant Next.js documentation under `node_modules/next/dist/docs/` before changing routes or conventions.
3. Reuse existing client, product, document, payment, money, PDF, email, reminder, audit, and authorization services.
4. Do not create a second invoice model or a second money/tax calculation path.
5. Do not create separate Codex and Claude backends.
6. Implement the REST/core capability before wrapping it as an MCP tool.
7. Keep P0 MCP tools single-resource and deterministic.
8. Preserve current API compatibility unless a migration is explicitly documented.
9. Make all writes tenant-scoped, permission-checked, idempotent, and audited.
10. Add the smallest runnable verification for every new consequential path.
11. Do not implement P1 features until the P0 release gates pass.
12. Surface any conflict between this PRD and the existing data model before making an irreversible migration.

---

## 29. Final product statement

Finvoyce should become the invoice lifecycle layer that both people and agents can trust.

A human can create and manage an invoice in the web app. A developer can integrate the same workflow through the API. Codex, Claude Code, and other compatible agents can operate through one safe MCP server. Every actor uses the same underlying records, calculations, permissions, and audit trail.

The differentiator is not the number of endpoints. It is a focused invoicing system that an agent can discover, integrate, test, and operate without compromising the account owner’s control.
