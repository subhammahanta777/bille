# Bille — project status

Read this first in a fresh session. For checkpoint-by-checkpoint detail on
recent work, read `docs/HANDOFF-2026-08-10.md` next — this file is the
orientation summary, that one is the log.

## What this is

Bille is a self-hosted invoicing and business-management app (replaces
Billdu). Full spec: `docs/requirements.md`. Design system: `DESIGN-apple.md`
(Apple-derived tokens — Action Blue `#0066cc`, parchment/canvas surfaces, SF
Pro/Inter type ramp, pill CTAs — encoded as Tailwind 4 `@theme` tokens in
`src/app/globals.css`).

**Naming**: the product is called "Bille" everywhere in the UI. `finvoyce.com`
is the domain used for outgoing platform email (`info@finvoyce.com` via Titan
Email) — a business/domain decision, not a product rename. Don't rename
anything to "Finvoyce" without the user explicitly asking for that.

**It is now multi-tenant.** Originally single-tenant (one deployment, one
business), converted mid-session: every table carries `business_id`, `/setup`
is real repeatable self-serve signup (not a one-time bootstrap), and every
query must be scoped by the signed-in user's business. This is the single
most important invariant in the codebase now — any new query against a
tenant-scoped table that isn't filtered by `business_id` is a real
cross-tenant data leak, not a style nit.

## Stack

Next.js 16.3.0 (App Router, Turbopack, async `params`/`cookies()`), React
19.2, TypeScript strict, Tailwind 4, Drizzle ORM + postgres.js, BullMQ +
Redis, Zod 4, decimal.js (money is integer minor-units, never floats),
Puppeteer (PDF/print rendering), nodemailer, vitest (unit + a separate
Postgres/Redis-backed integration suite), Playwright (minimal E2E, added
this session).

## Deployment

**Render** (web service, Docker, free tier) + **Neon** (Postgres) +
**Upstash** (Redis) + **Cloudflare R2** (brand-asset storage — Render's free
tier has no persistent disk) + **Titan Email** (`info@finvoyce.com`, system
account-lifecycle mail). All chosen specifically because none require a
credit card. Full runbook: `docs/deployment-render.md`.

Live at `bille-j0or.onrender.com` as of the last deploy. **Render's
auto-deploy may not be on** — check whether a push actually redeploys, or
whether "Manual sync" still needs a click each time.

### Env vars status (Render dashboard)

Confirmed added: `DATABASE_URL`, `REDIS_URL`, `APP_URL`, `NODE_ENV`,
`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.

**Not yet added** (documented in `render.yaml` and
`docs/deployment-render.md`, code is ready, credentials are not entered):
`SYSTEM_SMTP_HOST`, `SYSTEM_SMTP_PORT`, `SYSTEM_SMTP_USERNAME`,
`SYSTEM_SMTP_PASSWORD`, `SYSTEM_SMTP_SECURE`, `SYSTEM_MAIL_FROM_NAME`,
`SYSTEM_MAIL_FROM_ADDRESS` — Titan Email SMTP (`smtp.titan.email`, port 465
implicit TLS). Until these are set, the 4 account-lifecycle email kinds
(verification, invitation, password reset, security notice) will **throw in
production** rather than send — this is deliberate (loud failure over silent
mail loss), but it means signup verification etc. genuinely does not work on
the live deploy until this is done.

Neon/Upstash/R2 credentials were rotated at least once this session after
being pasted in chat — if picking this up in a new window, don't assume
values discussed earlier in any prior conversation are still current.

## Architecture patterns worth knowing before touching code

- **Money**: integer minor units everywhere, tax computed per rate-group not
  per-line, via `src/lib/money/**`. Never do arithmetic on a raw JS number.
- **Multi-tenant scoping**: `currentBusinessId()` / `user.businessId` from
  `src/lib/auth` for reads; `assertOwnedByCurrentBusiness(resourceBusinessId)`
  after any fetch-by-id, before mutating — throws a 404-shaped error, never
  403 (never confirm a cross-tenant resource exists).
- **Storage**: `src/lib/brand/storage.ts` dispatches between R2 (production)
  and local disk (dev) based on whether all 4 `R2_*` env vars are present —
  mirrors `src/lib/email/config.ts`'s same real-SMTP-vs-local-mailbox
  dev-fallback pattern. Both are lazy-evaluated at call time, never at module
  import — `next build` imports every route module during page-data
  collection, so eager env validation breaks the build (this bit us twice).
- **Email**: two independent paths as of this session. `SYSTEM_*` env vars
  (Titan/finvoyce.com) for the 4 account-lifecycle kinds; the existing
  per-business Postgres-backed credential store (`smtp_credentials` table)
  for the 2 business kinds (document delivery, payment reminders) a tenant
  sends to its own clients. Do not conflate these again.
- **Secrets**: SMTP/Xero/API-token credentials live in Postgres
  (`smtp_credentials`, `xero_credentials`, `xero_tokens`, `api_tokens`
  tables), not on Render's disposable filesystem — migrated this session.
  `src/lib/integrations/xero/sync-store.ts` is the one remaining holdout
  still writing to disk (flagged, not fixed).
- **Rendering**: one `DocumentRenderModel` feeds preview/print/email/PDF via
  a single component tree (`src/lib/render/**`) so branding never drifts
  between them. Font stacks in this codebase have bitten us twice — see
  "Lessons" below.

## Recent major work (most recent first)

1. **Production polish batch**: system-email/business-email split wired to
   Titan Email; real bug fix in the email font stack (raw HTML-attribute
   interpolation, not React — see Lessons); favicon + nav mark from a
   provided cat-outline icon pack; real public landing page at `/`
   (previously bounced every signed-out visitor straight to `/login`); a
   production-readiness copy sweep.
2. **3 remaining Phase-2 gaps closed**: the recurring-invoice BullMQ worker
   now processes every business per tick (was silently only ever doing one,
   via a new `instrumentation.ts` boot hook — this was the actual missing
   piece keeping any background worker from running in production at all);
   minimal Playwright E2E coverage added (there was none); per-document
   *theme* override exposed in the editor UI (logo override still isn't —
   see Pending).
3. **Phase 2 security-first backlog** (9 parallel tasks + adversarial
   review): signup rate-limiting (was completely open), verified SVG
   sanitisation with real tests, wrapped raw R2 SDK errors, migrated
   SMTP/Xero/API secrets off disk into Postgres, fixed a real PayPal
   double-crediting race with a DB constraint, invoice attachments built
   from scratch (was entirely missing).
4. **Multi-tenant conversion**: schema (`businesses` table, `business_id`
   everywhere), auth/RBAC, self-serve signup, every feature area re-scoped,
   plus a Codex-authored follow-up repair pass that fixed 3 tenant-unscoped
   unique indexes and several stale single-tenant reads the conversion
   itself had missed.

## Pending / next steps, roughly in priority order

1. **Add the 7 `SYSTEM_*` Titan Email env vars to Render** — blocks all
   account-lifecycle email in production right now.
2. **Per-document logo override** — theme override is done, logo isn't.
   `documentInputSchema`/`saveDocumentAction` don't yet accept a
   `brandAssetId` from user input (the data model and render resolution
   already support it correctly).
3. **Investigate the audit-write failure** noticed during E2E testing:
   `cookies() called outside a request scope` from a background worker.
   Non-destructive (the audit logger is designed to swallow and log rather
   than fail the operation), but may mean background-worker-initiated
   actions are silently missing from the audit trail now that
   `instrumentation.ts` actually starts those workers for the first time.
4. **Verify the recurring-worker fix against the live Render deploy**, not
   just local dev Postgres — `instrumentation.ts` needs a real deploy to
   prove it boots the workers correctly outside a local `next dev` process.
5. Minor cleanup flagged but not done: dead code in
   `src/lib/email/paths.ts`/`src/lib/integrations/xero/paths.ts` post
   credential-store migration; a stale doc comment in `src/lib/api/secrets.ts`.

## Lessons learned this session (worth not re-learning the hard way)

- **A `git rebase` reporting "Successfully rebased" is not proof of
  correctness.** One rebase this session silently kept the wrong side of a
  conflict on files touched by both branches, with zero conflict markers.
  Always diff a rebase's/merge's result against the pre-merge commit for any
  file touched on both sides, even when git reports clean.
- **Verify a commit in isolation before trusting it, not just the file you
  changed.** A build-breaking bug shipped once because a file was verified
  clean by itself while its caller (in a different file) had gone stale —
  use a real `git worktree` + fresh `docker build` to test an *exact
  commit*, not just the working tree.
- **Two independent font-stack bugs this session, same root cause class**:
  hardcoding `"SF Pro Display/Text, system-ui, -apple-system, sans-serif"`
  breaks on any non-Apple renderer (Linux/Docker for PDFs — no such fonts
  exist there; raw HTML-attribute interpolation for email — embedded double
  quotes truncate the attribute). Check font-stack literals carefully
  whenever they're touched again.
- **Env var validation must be lazy** (read at call time), never at module
  import — `next build` imports every route module during page-data
  collection, even `force-dynamic` ones, so eager validation of e.g.
  `DATABASE_URL`/R2/SMTP config breaks the production build for anyone
  whose build environment doesn't carry real credentials.
- **Never `git add -A` into a commit while parallel agents have unrelated
  work in flight** in the same working directory — stage the exact files a
  bounded task actually owns.
