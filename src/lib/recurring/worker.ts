/**
 * The BullMQ worker: the other end of `scheduler.ts`.
 *
 * `scheduler.ts` registers a repeatable job (`RECURRING_JOB_NAME`, ticking
 * every `POLL_INTERVAL_MS`); this file starts the `Worker` that receives each
 * tick and calls `runDueGeneration()`, which does the actual
 * lock-guarded `generateDueInvoices()` call. Structured the same way as
 * `src/lib/email/worker.ts` — a guarded dynamic `import("bullmq")` so this
 * module stays importable even when the optional `ioredis` peer dependency is
 * absent — and subject to the *same* blocker that file documents (plus one of
 * its own): see the long comment at the top of `./scheduler.ts` for why
 * `runDueGeneration()` cannot actually complete outside a real Next.js
 * request today, and what would need to exist to fix that.
 *
 * A tick's processor does not throw on a normal "nothing was due" or "another
 * run was in progress" outcome — those are successful jobs. It throws only
 * when `runDueGeneration()` itself throws, so BullMQ's retry/backoff policy
 * (set where the job is created, in `scheduler.ts`'s `scheduleRecurringGeneration`
 * call — inherited from the queue defaults) applies to genuine failures only.
 */

import { runDueGeneration } from "./scheduler";

/** Minimal shape used from the dynamically-imported `bullmq` module. */
interface BullmqWorkerLike {
  on(event: "failed", listener: (job: unknown, error: Error) => void): void;
  on(event: "error", listener: (error: Error) => void): void;
  close(): Promise<void>;
}

async function processTick(): Promise<void> {
  const result = await runDueGeneration();
  if (result.skipped) {
    console.log("[recurring-worker] skipped — another run was already in progress.");
    return;
  }
  console.log(`[recurring-worker] ${result.message}`);
}

/**
 * Starts the worker. Rejects if `bullmq`/`ioredis` cannot be loaded or Redis
 * cannot be reached — same contract as `startEmailWorker`.
 */
export async function startRecurringWorker(): Promise<BullmqWorkerLike> {
  const { env } = await import("@/env");
  const bullmq = await import("bullmq");
  const { RECURRING_QUEUE_NAME } = await import("./scheduler");

  const worker = new bullmq.Worker(RECURRING_QUEUE_NAME, () => processTick(), {
    connection: { url: env.REDIS_URL, maxRetriesPerRequest: null },
    // One tick at a time — ticks are cheap (an advisory-lock probe plus, at
    // most, whatever `generateDueInvoices` finds due) and serialising them
    // means the batch lock in `scheduler.ts` is never even contended by this
    // worker's own concurrency, only by a second worker process or a manual
    // "run now" click.
    concurrency: 1,
  }) as unknown as BullmqWorkerLike;

  worker.on("failed", (_job, error) => {
    console.error("[recurring-worker] generation tick failed:", error.message);
  });
  worker.on("error", (error) => {
    console.error("[recurring-worker] connection error:", error.message);
  });

  return worker;
}
