import "server-only";

/**
 * The BullMQ side of "a BullMQ scheduled job evaluates unpaid and overdue
 * documents daily" (§5). Mirrors `@/lib/email/queue` and `@/lib/email/worker`
 * on purpose — same guarded dynamic `import("bullmq")` (the optional
 * `ioredis` peer dependency is not installed in this environment), same
 * "never throw, degrade instead" shape. The build-time half of that problem —
 * a bare dynamic `import("bullmq")` gets statically traced by
 * webpack/Turbopack straight into bullmq's own `require("ioredis")` and fails
 * the production build with "Module not found: Can't resolve 'ioredis'",
 * independently of this file's try/catch, which only ever covered the
 * *runtime* case — is fixed by `next.config.ts`'s
 * `serverExternalPackages: ["bullmq", "ioredis"]`, Next's documented
 * mechanism for exactly this dependency shape (see `@/lib/email/queue`'s doc
 * comment for the full explanation).
 *
 * `startReminderScheduler()` is the one export a process actually calls: it
 * starts a `Worker` that runs `evaluateReminders()` on every triggered job,
 * and registers (idempotently — BullMQ dedupes an identical `repeat` config
 * by `jobId`) the daily repeatable job that triggers it. Like
 * `startEmailWorker`, it needs to run from `instrumentation.ts`'s `register()`
 * hook so it shares the Next.js server process's module resolution —
 * `server-only` throws under a bare `tsx`/`node` process. That file does not
 * exist yet and is outside this task's owned paths; see the reported
 * blockers.
 */

import { env } from "@/env";
import { db } from "@/db/client";
import { businesses } from "@/db/schema";

import { evaluateReminders } from "./evaluate";

export const REMINDER_QUEUE_NAME = "payment-reminders";
const JOB_NAME = "evaluate-reminders";
/** Once daily, 07:00 UTC — after most timezones' overnight batch, before the working day starts. */
const REPEAT_PATTERN = "0 7 * * *";

interface BullmqQueueLike {
  add(name: string, data: unknown, opts: Record<string, unknown>): Promise<{ id?: string }>;
  close(): Promise<void>;
}

interface BullmqWorkerLike {
  on(event: "failed", listener: (job: unknown, error: Error) => void): void;
  on(event: "error", listener: (error: Error) => void): void;
  close(): Promise<void>;
}

let cachedQueue: BullmqQueueLike | null = null;
let importFailed = false;

async function getReminderQueue(): Promise<BullmqQueueLike | null> {
  if (cachedQueue) return cachedQueue;
  if (importFailed) return null;

  try {
    const bullmq = await import("bullmq");
    const queue = new bullmq.Queue(REMINDER_QUEUE_NAME, {
      connection: { url: env.REDIS_URL, maxRetriesPerRequest: null },
    }) as unknown as BullmqQueueLike;
    await (queue as unknown as { waitUntilReady(): Promise<unknown> }).waitUntilReady();
    cachedQueue = queue;
    return queue;
  } catch (error) {
    importFailed = true;
    console.error(
      "Reminder queue unavailable — the daily evaluator will not run on a schedule. " +
        "Most likely cause: the optional `ioredis` package is not installed.",
      error,
    );
    return null;
  }
}

/** Registers the daily repeatable job. Safe to call more than once. */
export async function scheduleReminderEvaluation(): Promise<boolean> {
  const queue = await getReminderQueue();
  if (!queue) return false;

  await queue.add(
    JOB_NAME,
    {},
    { repeat: { pattern: REPEAT_PATTERN }, jobId: JOB_NAME, removeOnComplete: { age: 60 * 60 * 24 * 30 } },
  );
  return true;
}

/**
 * Starts the worker that runs `evaluateReminders()` for each triggered job,
 * and registers the schedule. Returns `null` — never throws — when
 * bullmq/ioredis cannot be loaded or Redis is unreachable, matching
 * `getEmailQueue`'s contract.
 */
export async function startReminderScheduler(): Promise<BullmqWorkerLike | null> {
  try {
    const bullmq = await import("bullmq");
    const worker = new bullmq.Worker(REMINDER_QUEUE_NAME, async () => {
      for (const { id } of await db.select({ id: businesses.id }).from(businesses)) {
        await evaluateReminders(id);
      }
    }, {
      connection: { url: env.REDIS_URL, maxRetriesPerRequest: null },
    }) as unknown as BullmqWorkerLike;

    worker.on("failed", (_job, error) => {
      console.error("Reminder evaluation job failed:", error.message);
    });
    worker.on("error", (error) => {
      console.error("Reminder worker connection error:", error.message);
    });

    await scheduleReminderEvaluation();
    return worker;
  } catch (error) {
    console.error(
      "Reminder scheduler could not start — the daily evaluator will not run. " +
        "Most likely cause: the optional `ioredis` package is not installed.",
      error,
    );
    return null;
  }
}
