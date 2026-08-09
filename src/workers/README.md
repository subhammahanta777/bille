# Workers

Standalone entrypoints for background processing. Each one loads its own
environment (`../db/load-env`) since nothing here runs inside Next.js's own
env loading.

## `recurring.ts` — recurring invoice generation (§4.3)

```
npx tsx src/workers/recurring.ts
```

Registers a BullMQ repeatable job (`recurring-invoices` queue,
`generate-due-invoices` job, once an hour by default — see
`POLL_INTERVAL_MS` in `src/lib/recurring/scheduler.ts`) and starts the
`Worker` that processes it. Each tick calls `generateDueInvoices()`
(`src/lib/recurring/actions.ts`, unmodified) under a Postgres advisory lock
(`src/lib/recurring/scheduler.ts`'s `runDueGeneration`), then best-effort
emails any generated invoice whose recurring definition has `autoSend` set.

**Idempotency.** `generateDueInvoices()` only ever generates a definition
whose `nextRunDate` has not yet moved past today, and advances that date in
the same transaction that creates the invoice — but that is a read-then-write
across two statements, so two genuinely *concurrent* calls (a duplicated
BullMQ delivery, a stalled-job reprocess, two worker processes on the same
tick) could otherwise race past the check and double-bill a client.
`runDueGeneration()` closes that gap with a `pg_try_advisory_xact_lock` —
visible to every process on the same Postgres instance, not an in-memory
flag — so at most one generation run is ever in flight at a time. A caller
that finds the lock held skips this tick entirely rather than queueing up;
the next tick tries again, so contention costs at most one poll interval of
delay, never a duplicate invoice. See the long comment at the top of
`src/lib/recurring/scheduler.ts` for the full reasoning, including why the
guard is one lock for the whole batch rather than one per (definition,
period): the per-definition unit of work is a private function this build
does not own and must not rewrite. The ideal fix — a partial unique index on
`documents(recurring_invoice_id, issue_date)` — is a schema change and is
reported separately rather than added here.

**Does not currently run.** Starting this file with a bare `tsx` process
throws on startup: `generateDueInvoices()` imports the `server-only` package
(via `@/lib/auth`) and calls `requirePermission()`, which needs
`cookies()` from `next/headers` — both require living inside a real Next.js
HTTP request, which a standalone Node process never has. This is the same
constraint `src/lib/email/worker.ts` already documents (solved there by
starting the worker from `instrumentation.ts`'s `register()` hook instead of
a script), plus an additional one unique to this worker: even from inside the
Next.js process, a BullMQ job callback still is not itself an HTTP request,
so `cookies()` would still throw. Fixing this needs, at minimum, a small
internal route handler that the worker calls over HTTP carrying a session
token minted directly via `insertSession()` (`src/lib/auth/store.ts`, which
is deliberately cookie-free) — `instrumentation.ts` and `src/app/api/**` are
both outside this build's owned paths. Everything in `src/lib/recurring/scheduler.ts`
and `worker.ts` is written to be correct once that plumbing exists; the
concurrency guard itself (`withAdvisoryLock`) is unit-tested today without
needing any of it — see `src/lib/recurring/scheduler.test.ts`.

## Email worker

`src/lib/email/worker.ts` (`startEmailWorker`) has the equivalent role for
outbound mail — see its own doc comment for the `server-only` constraint it
already ran into. It is not wired up here; whoever builds `instrumentation.ts`
should start both `startEmailWorker()` and, once the blocker above is
resolved, this worker's `startRecurringWorker()` from the same `register()`
hook, since both need to live inside the Next.js server process rather than
as separate scripts.
