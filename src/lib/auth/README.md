# Authentication and access control

Session-based auth for Bille. Covers `docs/requirements.md` §3 (roles and
access) and the authentication/authorization half of §6.

## Shape of it

| File | Runs where | What it is |
|---|---|---|
| `permissions.ts` | anywhere | The role matrix and `can()`. **Zero imports** — safe in a client bundle, a worker or a test. |
| `tokens.ts` | anywhere (Node) | Token minting, SHA-256 hashing, TTL constants. `node:crypto` only. |
| `store.ts` | server | Every session/user SQL query. No `next/headers`, so `proxy.ts` can use it. |
| `credentials.ts` | server | `authenticate()` and `changePassword()`. The only module that touches bcrypt. |
| `session.ts` | server (request scope) | `createSession` / `getSession` / `destroySession`, cookie-bound. |
| `rbac.ts` | server | `requireUser`, `requireRole`, `requirePermission`, `authorize`. |
| `devices.ts` | server | Authorised session/device listing for the owner. |
| `user-agent.ts` | anywhere | `describeUserAgent()` — "Chrome on macOS" from a UA string. |
| `actions.ts` | server | `"use server"` — login, logout, session revocation. |
| `login-schema.ts` | anywhere | zod schema + form state type, importable from the client. |
| `../../proxy.ts` | server | `/login` ⇄ `(app)` redirects. |

Import from the barrel: `import { requireUser, can } from "@/lib/auth"`.
`actions.ts` and `login-schema.ts` are the two exceptions — import those by path.

## How sessions work

1. `createSession(userId)` mints 32 random bytes (`base64url`) and puts them in
   an `httpOnly`, `sameSite=lax`, `secure`-in-production cookie named
   `bille_session`.
2. The `sessions` row is keyed by `sha256(token)`, **not** the token. A database
   dump therefore does not yield a set of live cookies.
3. The cookie is opaque. It is not a JWT and carries no user data, no role and
   no claims — authority lives in the row, so revocation takes effect on the
   next request rather than at token expiry.
4. Sessions last 30 days and slide: `proxy.ts` refreshes `lastUsedAt` and the
   expiry at most once an hour per session.

Passwords are hashed by `@/db/password` (bcrypt, cost 12) — the *same* module
`src/db/seed.ts` uses, which is why the seeded owner can sign in. Nothing in
this directory hashes a password itself. A hash stored at a lower cost is
upgraded transparently on the next successful login.

## Enforce authorization in the data layer, not the UI

§6 requires access to be *gated*. Hiding a button is a courtesy; the gate is the
guard at the top of the function that does the work. Every server action and
every query helper that reads or writes business data must open with one:

```ts
"use server";
import { requirePermission } from "@/lib/auth";

export async function deleteInvoice(id: string) {
  await requirePermission("delete_document");
  // …
}
```

```ts
// A read helper — an accountant may see this, a deactivated user may not.
export async function getRevenueByMonth(year: number) {
  await requirePermission("view_financials");
  // …
}
```

- `requireUser()` → the signed-in `AuthUser`, or **redirects** to `/login`.
- `requireRole("owner")` / `requireOwner()` → throws `AuthorizationError` (403).
- `requirePermission(action)` → the usual choice; respects per-user overrides.
- `authorize(user, action)` → synchronous, for inside a transaction or a loop.
- `can(user, action)` → boolean, for deciding whether to *render* a control.
  Always pair it with a guard in the action the control triggers.

If you wrap a guard in `try/catch`, re-throw anything that is not an
`AuthorizationError` — swallowing Next's redirect signal turns a sign-out into a
blank page. `isAuthorizationError(error)` is exported for this.

## The matrix

`owner` has everything. The other two:

| Action | `team_member` | `accountant` |
|---|---|---|
| `view_document` | ✔ | ✔ |
| `create_document` | ✔ | — |
| `edit_document` | ✔ | — |
| `send_document` | ✔ | — |
| `delete_document` | — | — |
| `manage_clients` | ✔ | — |
| `manage_products` | ✔ | — |
| `manage_expenses` | ✔ | — |
| `manage_payments` | — | — |
| `view_financials` | ✔ | ✔ |
| `export_data` | — | ✔ |
| `manage_settings` | — | — |
| `manage_branding` | — | — |
| `manage_tax_settings` | — | — |
| `manage_payment_settings` | — | — |
| `manage_team` | — | — |

A `team_member`'s `users.permissions` JSON can widen or narrow most of these
(see `OVERRIDE_KEYS`). Three can never be granted by an override —
`manage_team`, `manage_payment_settings` and `manage_tax_settings` — because §3
gives team management to the owner and names tax and payment settings as the
example of what a team member must not touch. `taxSettingsManage` is honoured as
a *denial* only.

Deactivating a user (`users.isActive = false`) denies everything, including for
an owner, so revoking access never means unpicking grants one by one.

## Signing out

There is no logout route; use the action from a plain form, no client component
required:

```tsx
import { logoutAction } from "@/lib/auth/actions";

<form action={logoutAction}>
  <Button type="submit" variant="darkUtility" size="compact">Sign out</Button>
</form>
```

## Device and session control (§3)

```ts
import { listAllActiveSessions, listMyActiveSessions } from "@/lib/auth";
import { revokeSessionAction, revokeOtherSessionsAction } from "@/lib/auth/actions";
```

`listAllActiveSessions()` is owner-only and covers the whole business; each row
carries a `device` label, IP, creation and last-use times, and `isCurrent`.
`revokeSessionAction(id)` lets anyone revoke their own session and the owner
revoke anyone's — checked against the session's real owner, not the caller's UI.
`changePassword()` in `credentials.ts` signs the other devices out by default.

## The proxy

`src/proxy.ts` (not the repo root — Next resolves it beside `src/app`) exports
`proxy` and runs on the Node.js runtime. It sends unauthenticated requests to
`/login?next=…` and confirmed sessions away from `/login` to `/dashboard`, and
expires cookies whose session no longer exists. It resolves the cookie against
the database rather than merely checking that one is present, because an
optimistic check would ping-pong a stale cookie between `/login` and
`requireUser()`. If the database is unreachable it degrades to a shape-only
check and lets the request through to a data layer that will refuse it.

It is not the authorization boundary. Roles are never checked there.
