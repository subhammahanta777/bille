# Integration tests

Everything under `src/test/**` is one thing: an integration suite that runs
against the **real** Postgres and Redis from `../docker-compose.yml`, not
mocks. `pnpm run test` (the `src/**/*.test.ts` suite, `vitest.config.mts`)
never touches a database — this is the suite that does.

## Running it

`package.json` is off limits to this task, so there is no `pnpm run
test:integration`. Run it directly:

```bash
export PATH="$HOME/.nvm/versions/node/v24.19.0/bin:$PATH"
docker compose -f ../docker-compose.yml up -d   # Postgres + Redis, if not already running
pnpm exec vitest run --config vitest.integration.config.mts
```

Watch mode: drop `run`. A single file or spec name filters the normal vitest
way, e.g. `pnpm exec vitest run --config vitest.integration.config.mts
overdue-predicate`.

Nothing needs to be built or migrated by hand first — `globalSetup`
(`src/test/support/global-setup.ts`) does it as part of the run, every run:
drops and recreates a disposable database, migrates it with the real
`src/db/migrations`, and confirms Redis answers a PING. Point `.env.local` at
your local Postgres/Redis (see `../.env.example`) and that is the only setup
required.

## Why it needs its own config

`vitest.integration.config.mts` is deliberately a separate file from
`vitest.config.mts`, not an extra `include` glob on the same one:

- The default suite must stay fast and dependency-free. This one refuses to
  start unless Postgres and Redis are actually reachable.
- Integration specs are named `*.spec.ts`; unit tests are `*.test.ts`. The two
  patterns don't overlap, so `pnpm run test` cannot accidentally pull the
  database in, and this config cannot accidentally re-run the pure-logic
  suite against a database it doesn't need.
- Tests run one file at a time (`fileParallelism: false`, `maxWorkers: 1`,
  `pool: "forks"`). Every spec truncates and reseeds the whole database in
  `beforeEach` (`src/test/support/db-reset.ts`) — two spec files running at
  once would truncate out from under each other. The concurrency that
  actually matters — genuinely parallel *transactions* against the numbering
  sequence — is created deliberately inside
  `src/test/integration/numbering-concurrency.spec.ts`, against its own
  connection pool, not by running spec files in parallel.

## Isolation model: full truncate, not a disposable schema or a per-test rollback

The task brief mentions two designs — "a disposable schema (or transactional
rollback per test)". This suite does neither, on purpose (see the comment at
the top of `src/test/support/db-reset.ts` for the full reasoning): it
provisions one **disposable database**, `bille_integration_test` by default,
in `globalSetup`, and truncates every one of its 16 tables in `beforeEach`.

- A disposable *schema per test* would need a naming scheme, a
  `search_path` threaded through the connection, and cleanup of possibly many
  schemas on every run. A disposable *database* gets the same isolation from
  the developer's own `app_dev` with one `CREATE DATABASE` in `globalSetup`
  and one `DROP DATABASE` in its teardown.
- A rollback-per-test would need every module under test — `documents/queries.ts`,
  `reports/queries.ts`, `team/actions.ts`, … — to accept an injected
  transaction handle instead of importing the shared `db` from
  `@/db/client` directly. They don't, and adding that parameter everywhere
  purely so tests could roll back would be a bigger, riskier change than the
  integration suite itself. `TRUNCATE … CASCADE` against a database nothing
  else uses is one statement and needs no changes to application code.

**This can never touch your development database.** `src/test/support/env.ts`
derives the integration database's name and connection URL from your own
`DATABASE_URL`, refuses to start if the two names ever coincide, and every
statement that runs `CREATE`/`DROP DATABASE` names the integration database
explicitly — never the one `DATABASE_URL` in `.env.local` actually points at.
Override the name (e.g. to run two checkouts side by side) with
`BILLE_INTEGRATION_DATABASE=some_other_name`.

## What's covered

- `dashboard-aggregates.spec.ts` — the regression this suite exists to catch:
  a correlated subquery over `payments` that silently returns 0 for every row
  (four instances of exactly this were found by hand in a browser, not by a
  test, before this suite existed). Every aggregate the dashboard and list
  views read — `getDashboardSummary`, `getMonthlyRevenue`, `listDocuments`'
  rollups, `countDocumentsByFilter` — is checked against hand-computed totals
  from known fixtures.
- `numbering-concurrency.spec.ts` — `allocateNumber` under genuinely parallel
  transactions (a dedicated, wide connection pool, not the app's default
  5-connection one) produces no duplicate and no gap; a transaction that
  allocates a number and then fails gives the number back rather than
  burning it.
- `payment-status.spec.ts` — a partial payment reduces the balance without
  settling the document; the payment that reaches the total flips
  unpaid → paid and stamps `paidAt`; an overpayment still settles it; the
  dashboard's outstanding total tracks the same balance the detail view
  shows.
- `overdue-predicate.spec.ts` — the list view's stored-`status` filter and
  the dashboard's live due-date predicate agree once `syncOverdueStatuses`
  has run, and a stale `overdue` flag is demoted when a due date moves into
  the future.
- `rbac.spec.ts` — a `team_member` calling an owner-only mutation
  (`inviteMemberAction`) or one outside their base grant
  (`recordPaymentAction`) is refused *at the data layer*, before any row is
  written — not merely hidden behind a disabled button — with an owner
  performing the identical call as a positive control.

## What each support module is

- `support/env.ts` — the first thing loaded, in every process this suite
  touches. Points `process.env.DATABASE_URL` at the disposable database
  before `@/db/client` can be imported and cache a pool against the wrong
  one. Import order matters: nothing else in `src/test` may import
  `@/db/client` (directly or transitively) above a `./env` import.
- `support/global-setup.ts` — runs once, in vitest's main process. Drops and
  recreates the integration database, runs the real migrations against it,
  confirms Redis answers a PING, and returns the teardown that drops it again.
- `support/setup.ts` — runs once per spec *file*. Resets the cookie jar and
  truncates the database before every test in that file.
- `support/db-reset.ts` — the truncate-everything helper `setup.ts` calls.
- `support/fixtures.ts` — plain, explicit row builders (`createUser`,
  `createClient`, `createDocument`, `createPayment`). They write
  already-correct totals straight onto the row rather than going through
  `calculateDocumentTotals` — the aggregate queries under test never read line
  items, and the money engine's own arithmetic already has unit coverage.
- `support/auth.ts` — `signInAs(userId)` plants a real session row (via the
  real `insertSession`) and the matching cookie in the `next/headers` stub, so
  `requirePermission` et al. see exactly what they would from a browser.
  `signOut()` clears it.
- `support/stubs/*.ts` — the framework-boundary stubs `vitest.integration.config.mts`
  aliases in place of Next.js modules that only work inside a real request:
  - `server-only.ts` — no-op (the real package throws under plain Node).
  - `next-headers.ts` — an in-memory `cookies()`/`headers()` jar, mutated only
    through `support/auth.ts`.
  - `next-cache.ts` — `refresh()`/`revalidateTag()`/`updateTag()` as no-ops;
    there is no router cache to invalidate outside a running Next.js server.
  - `next-navigation.ts` — `redirect()` throws a plain, greppable error
    instead of the real framework signal, since there is no error boundary
    here to catch it. Every test that calls a guarded action signs a user in
    first (see `support/auth.ts`) specifically to avoid hitting this.

## A note on Redis

`REDIS_URL` is required (see `support/env.ts`) and `global-setup.ts` PINGs it
with a raw `node:net` socket — deliberately not a client library. `bullmq` is
an installed dependency, but its own `ioredis` dependency is not resolvable
in this project's `node_modules` (`node -e "require.resolve('ioredis')"`
fails, including via `require('bullmq')` itself), and this task cannot run
`pnpm add` to fix that. The recurring-invoice scheduler that would actually
use Redis is therefore not exercised here; the PING at least fails the whole
run loudly, before any test starts, if Redis is not reachable — consistent
with the "real Postgres and Redis" premise for everything this suite does
cover.
