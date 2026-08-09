/**
 * CLI entrypoint for the recurring-invoice generation worker (§4.3).
 *
 * Run it with:
 *
 *   npx tsx src/workers/recurring.ts
 *
 * It registers the repeatable "check for due invoices" job on the shared
 * Redis queue (idempotent — safe to run from every worker process on every
 * boot, see `scheduleRecurringGeneration`'s doc comment) and then starts the
 * BullMQ `Worker` that processes each tick.
 *
 * **This currently cannot run as a bare `tsx` process, and running it this
 * way will throw immediately on startup.** `./scheduler.ts`'s top-of-file
 * comment has the full explanation and the verified error text; the short
 * version: `runDueGeneration()` eventually calls `generateDueInvoices()`,
 * which imports the `server-only` package (via `@/lib/auth`) and also needs
 * an active Next.js HTTP request for `cookies()` — neither of which a
 * standalone Node process has. This file is written to be correct *once*
 * that plumbing exists (an `instrumentation.ts` boot hook plus, most likely,
 * a small internal route handler the worker calls with a directly-minted
 * session token) — see this build's reported blockers for exactly what is
 * still missing and why it is out of this build's owned paths. Until then,
 * treat this file as the target shape, not a working script.
 *
 * Graceful shutdown: SIGINT/SIGTERM close the BullMQ worker (finishes the
 * in-flight tick, stops taking new ones) before the process exits, so a
 * deploy or restart never kills a generation run mid-transaction.
 */

import "../db/load-env";

async function main(): Promise<void> {
  const { scheduleRecurringGeneration, closeRecurringQueue } = await import(
    "../lib/recurring/scheduler"
  );
  const { startRecurringWorker } = await import("../lib/recurring/worker");

  await scheduleRecurringGeneration();
  console.log("[recurring-worker] repeatable job registered.");

  const worker = await startRecurringWorker();
  console.log("[recurring-worker] listening for ticks.");

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[recurring-worker] ${signal} received, shutting down…`);
    await worker.close();
    await closeRecurringQueue();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((error) => {
  console.error("[recurring-worker] failed to start:", error);
  process.exit(1);
});
