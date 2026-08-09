/**
 * Schedules and idempotency-guards §4.3's automatic invoice generation.
 *
 * `generateDueInvoices()` (`./actions.ts`) already does the actual work — this
 * file only decides *when* it runs and makes sure it can never double-bill a
 * client. It does not touch `./actions.ts`, `./queries.ts` or `./types.ts`;
 * those are owned by the build that wrote the generator.
 *
 * ## Idempotency — the guard the task asks for
 *
 * `generateDueInvoices()`'s own doc comment argues it is "idempotent per due
 * date" because a definition whose `nextRunDate` has moved past today produces
 * nothing on a second call. That is true for two calls that don't overlap, but
 * it is a read-then-write across two separate statements (the outer `SELECT`
 * of due ids in `generateDueInvoices`, then a `nextRunDate` `UPDATE` inside
 * `generateOne`'s own transaction) — nothing stops a *second, truly concurrent*
 * call to `generateDueInvoices()` from reading the same "still due" row before
 * the first call's transaction commits. A duplicated BullMQ delivery, a
 * stalled-job reprocess, or two worker processes both picking up the same tick
 * are exactly that scenario, and the result would be two invoices for one
 * period.
 *
 * `runDueGeneration()` closes that gap with a **Postgres session-level
 * advisory lock** (`pg_try_advisory_xact_lock`), not an in-memory flag: it is
 * visible to every process connected to the same database, so it holds across
 * worker restarts and multiple worker instances, not just within one Node
 * process. A second caller that finds the lock held does not queue up behind
 * it — it no-ops for this tick. The next scheduled tick tries again, so a
 * missed tick from lock contention is never a missed invoice, only a delayed
 * one (at most one poll interval late).
 *
 * The lock is coarse — one key for the whole batch, not one per
 * (definition, period) — because the per-definition unit of work
 * (`generateOne`) is a private function inside `./actions.ts`, which this
 * build must not rewrite. Locking the one entry point this file is allowed to
 * call gives the same guarantee the task asks for (no due invoice is ever
 * generated twice) with the smallest change that stays inside owned files.
 *
 * The ideal fix is a partial unique index —
 * `unique (recurring_invoice_id, issue_date) where recurring_invoice_id is not null`
 * on `documents` — which would make a duplicate a constraint violation instead
 * of a race to avoid. That is a schema change and this build may not add
 * migrations; see `schemaChangesNeeded` in the final report.
 *
 * ## Why this cannot run as a bare `tsx` script today
 *
 * `generateDueInvoices()` opens with `requirePermission("create_document")`,
 * which reads the session cookie via `next/headers`'s `cookies()`. Verified
 * empirically while building this file: importing `./actions` under a plain
 * `tsx` process throws immediately —
 *
 * ```
 * Error: This module cannot be imported from a Client Component module.
 * It should only be used from a Server Component.
 *     at .../node_modules/server-only/index.js:1:7
 *     at .../src/lib/auth/rbac.ts:1:8
 * ```
 *
 * — because `@/lib/auth` imports the `server-only` package, which throws
 * unconditionally unless the module graph is resolved under Next's
 * `react-server` package-export condition. This is the *exact* blocker
 * `src/lib/email/worker.ts` already documents and solves by starting from
 * `instrumentation.ts`'s `register()` hook instead of a standalone script —
 * that file does not exist yet and is outside every build's owned paths so
 * far (see this build's reported blockers).
 *
 * Fixing the import condition is not the whole story here, though. Even
 * running inside the Next process, `cookies()` needs an *active HTTP request*
 * — it reads `workAsyncStorage.getStore()`, which a `register()` hook or a
 * BullMQ job callback never has, because neither one is Next handling a
 * request. So `requirePermission()` inside `generateDueInvoices()` will still
 * throw ("no request store") even after `instrumentation.ts` exists. The
 * generator's own doc comment calls itself callable from "a BullMQ repeatable
 * job, and a cron-driven CLI" — true only once something gives that call a
 * request to sit inside, e.g. a small authenticated internal route handler the
 * worker calls over HTTP with a session token minted directly via
 * `insertSession()` (`@/lib/auth/store`, which is deliberately cookie-free).
 * That route handler does not exist and `src/app/api/**` is not an owned path
 * for this build either — reported as a blocker, not silently worked around
 * with a hand-rolled Server Action wire-protocol call, which would be far more
 * fragile than the missing route it's standing in for.
 *
 * Every function below is therefore written to be *correct once that plumbing
 * exists*, and is unit-tested at the one seam that does not need it — the
 * lock-guard control flow (`withAdvisoryLock`), exercised with an injected
 * fake lock so the double-fire case is covered without a database. Anything
 * that touches Postgres, BullMQ or the render/email pipeline is loaded with a
 * dynamic `import()` inside the function that needs it (the same idiom
 * `src/lib/email/queue.ts` already uses for the optional `ioredis` peer
 * dependency), so this module stays importable — and its pure pieces
 * testable — in a plain Node/vitest process that never touches `server-only`.
 *
 * ## Multi-tenant gap (unresolved, on top of the plumbing gap above)
 *
 * `generateDueInvoices()` now scopes its due-list to `requirePermission()`'s
 * caller — one business per call, matching the "every read/write is scoped to
 * the current business" rule the rest of this codebase follows. A single
 * global BullMQ repeatable tick calling it once, as this file does, would
 * therefore only ever generate for whichever one business a minted session
 * token belongs to — every other tenant's due invoices would silently never
 * fire. Fixing that needs either a per-business tick (iterate businesses,
 * mint/impersonate a scope per iteration) or an internal generation path that
 * takes a business id directly instead of reading it off a session — neither
 * of which exists yet, and both are blocked on the same missing
 * `instrumentation.ts` / internal-route plumbing described above. Not fixed
 * here: it is a second, independent blocker on the same already-blocked path,
 * not a regression introduced by the business-scoping itself.
 */

import { hoursToMilliseconds } from "date-fns";

import { clients, documents, recurringInvoices } from "@/db/schema";
import { and, eq, inArray } from "drizzle-orm";

import { documentTypeLabel } from "@/lib/clients/format";

import type { GenerationResult } from "./actions";
import type { DocumentDeliveryData, EmailAttachment } from "@/lib/email/types";

export const RECURRING_QUEUE_NAME = "recurring-invoices";
export const RECURRING_JOB_NAME = "generate-due-invoices";

/** How often the repeatable job checks for due definitions. */
export const POLL_INTERVAL_MS = hoursToMilliseconds(1);

/**
 * Fixed key for the batch-level advisory lock. Arbitrary but stable — it must
 * never change once deployed, or a lock held under the old key would no
 * longer guard a caller using the new one. `pg_advisory_xact_lock` takes a
 * bigint; any plain JS integer is a valid (if sparse) key space.
 */
const GENERATION_LOCK_KEY = 772_244_001;

export interface DueGenerationResult extends GenerationResult {
  /** True when this tick found the lock already held and did nothing. */
  skipped: boolean;
}

/* -------------------------------------------------------------------------- */
/* The pure guard — no imports, fully unit-testable                          */
/* -------------------------------------------------------------------------- */

export type LockOutcome<T> = { ran: true; result: T } | { ran: false };

/**
 * Runs `task` only if `tryLock()` reports success; otherwise reports
 * `{ ran: false }` without calling `task` at all. This is the whole
 * concurrency guard, factored out so it can be unit-tested (the double-fire
 * case the task asks for) with a fake lock instead of a real database — see
 * `scheduler.test.ts`.
 */
export async function withAdvisoryLock<T>(
  tryLock: () => Promise<boolean>,
  task: () => Promise<T>,
): Promise<LockOutcome<T>> {
  const acquired = await tryLock();
  if (!acquired) return { ran: false };
  return { ran: true, result: await task() };
}

/* -------------------------------------------------------------------------- */
/* The real thing — Postgres, generateDueInvoices, email                     */
/* -------------------------------------------------------------------------- */

/**
 * One generation tick: acquire the batch lock, run `generateDueInvoices()` if
 * acquired, then (outside the lock, so a slow PDF render or SMTP round trip
 * never holds the advisory lock open) best-effort auto-send whatever came out
 * of definitions with `autoSend` set.
 *
 * The lock is released as soon as `generateDueInvoices()` returns (its
 * transaction commits) rather than being held for the auto-send step —
 * holding a Postgres connection idle through a Puppeteer render and an SMTP
 * call would tie up a slot in an already-small pool for no benefit, since
 * auto-send never mutates `recurring_invoices` and has nothing left to race.
 *
 * ponytail: a crash in the narrow window between the generation transaction
 * committing and `autoSendGenerated` finishing drops that one email silently
 * — the invoice itself is never lost or duplicated, only its auto-send. Add a
 * `documents.auto_send_sent_at`-style marker (schema change, see
 * `schemaChangesNeeded`) if that gap ever matters in practice.
 */
export async function runDueGeneration(): Promise<DueGenerationResult> {
  const { pgClient } = await import("@/db/client");

  const outcome = await pgClient.begin(async (tx) => {
    return withAdvisoryLock(
      async () => {
        const [row] = await tx<{ locked: boolean }[]>`
          select pg_try_advisory_xact_lock(${GENERATION_LOCK_KEY}) as locked
        `;
        return row?.locked ?? false;
      },
      async () => {
        const { generateDueInvoices } = await import("./actions");
        return generateDueInvoices();
      },
    );
  });

  if (!outcome.ran) {
    return {
      generated: 0,
      documentIds: [],
      skipped: true,
      message: "Another recurring-generation run is already in progress; this tick was skipped.",
    };
  }

  if (outcome.result.documentIds.length > 0) {
    await autoSendGenerated(outcome.result.documentIds);
  }

  return { ...outcome.result, skipped: false };
}

/**
 * Emails every generated document whose recurring definition has `autoSend`
 * set. Best-effort: a PDF render failure sends the email without an
 * attachment rather than losing the delivery, and a queue/send failure for
 * one document does not stop the others — `queueEmail` itself never throws
 * for a delivery failure (see its own doc comment), and the loop here
 * likewise isolates one document's failure from the rest of the batch.
 */
async function autoSendGenerated(documentIds: string[]): Promise<void> {
  const { db } = await import("@/db/client");

  const rows = await db
    .select({
      id: documents.id,
      businessId: documents.businessId,
      documentType: documents.documentType,
      number: documents.number,
      issueDate: documents.issueDate,
      dueDate: documents.dueDate,
      currency: documents.currency,
      totalAmount: documents.totalAmount,
      paymentInstructions: documents.paymentInstructions,
      clientName: clients.companyName,
      clientEmail: clients.email,
    })
    .from(documents)
    .innerJoin(recurringInvoices, eq(recurringInvoices.id, documents.recurringInvoiceId))
    .leftJoin(clients, eq(clients.id, documents.clientId))
    .where(and(inArray(documents.id, documentIds), eq(recurringInvoices.autoSend, true)));

  if (rows.length === 0) return;

  const { queueEmail } = await import("@/lib/email/queue");
  const { buildDocumentRenderModel, renderDocumentPdf } = await import("@/lib/render");

  for (const row of rows) {
    // No number means allocation was skipped (shouldn't happen for an
    // autoSend definition — generateOne only allocates one when autoSend is
    // set — but a document with no address to send to or no number to show
    // is not something to mail out).
    if (!row.clientEmail || !row.number) continue;

    const data: DocumentDeliveryData = {
      documentTypeLabel: documentTypeLabel(row.documentType),
      documentNumber: row.number,
      clientName: row.clientName ?? "there",
      issueDate: row.issueDate,
      dueDate: row.dueDate,
      total: { amount: row.totalAmount, currency: row.currency },
      // Freshly generated and just numbered: nothing has been paid yet.
      amountDue: { amount: row.totalAmount, currency: row.currency },
      paymentInstructions: row.paymentInstructions,
    };

    let attachments: EmailAttachment[] | undefined;
    try {
      const model = await buildDocumentRenderModel(row.id);
      if (model) {
        const pdf = await renderDocumentPdf(model);
        attachments = [
          {
            filename: `${row.number}.pdf`,
            contentBase64: pdf.toString("base64"),
            contentType: "application/pdf",
          },
        ];
      }
    } catch (error) {
      console.error(
        `Recurring auto-send: could not render a PDF for ${row.number}; sending without an attachment.`,
        error,
      );
    }

    await queueEmail("document_delivery", row.clientEmail, data, {
      businessId: row.businessId,
      attachments,
      entityType: "documents",
      entityId: row.id,
    });
  }
}

/* -------------------------------------------------------------------------- */
/* Repeatable job registration                                               */
/* -------------------------------------------------------------------------- */

/** Minimal shape used from the dynamically-imported `bullmq` module. */
interface BullmqQueueLike {
  add(
    name: string,
    data: Record<string, never>,
    opts: Record<string, unknown>,
  ): Promise<{ id?: string }>;
  waitUntilReady(): Promise<unknown>;
  close(): Promise<void>;
}

let cachedQueue: BullmqQueueLike | null = null;
let importFailed = false;

/**
 * The queue, constructed on first use and cached — same shape as
 * `src/lib/email/queue.ts`'s `getEmailQueue()`, including the "never throws,
 * null means unavailable" contract.
 */
export async function getRecurringQueue(): Promise<BullmqQueueLike | null> {
  if (cachedQueue) return cachedQueue;
  if (importFailed) return null;

  try {
    const { env } = await import("@/env");
    const bullmq = await import("bullmq");
    const queue = new bullmq.Queue(RECURRING_QUEUE_NAME, {
      connection: { url: env.REDIS_URL, maxRetriesPerRequest: null },
    }) as unknown as BullmqQueueLike;
    await queue.waitUntilReady();
    cachedQueue = queue;
    return queue;
  } catch (error) {
    importFailed = true;
    console.error(
      "Recurring-invoice queue unavailable — the repeatable generation job was not registered.",
      error,
    );
    return null;
  }
}

/**
 * Registers the repeatable job that drives §4.3's automatic generation.
 * Idempotent: BullMQ keys a repeatable job by its name + repeat options, so
 * calling this again with the same `POLL_INTERVAL_MS` (e.g. on every worker
 * boot) updates nothing and creates no duplicate — it is safe to call from
 * every process that starts the worker.
 */
export async function scheduleRecurringGeneration(): Promise<void> {
  const queue = await getRecurringQueue();
  if (!queue) return;

  await queue.add(
    RECURRING_JOB_NAME,
    {},
    {
      jobId: RECURRING_JOB_NAME,
      repeat: { every: POLL_INTERVAL_MS },
      removeOnComplete: { age: 60 * 60 * 24 },
      removeOnFail: { age: 60 * 60 * 24 * 7 },
    },
  );
}

/** Closes the cached connection. For the worker process, on shutdown. */
export async function closeRecurringQueue(): Promise<void> {
  if (cachedQueue) {
    await cachedQueue.close();
    cachedQueue = null;
  }
}
