import "server-only";

/**
 * The BullMQ worker: the other end of `queue.ts`.
 *
 * Each job is exactly the payload `queueEmail()` built; the processor calls
 * `sendEmail()` and *throws* on a `"failed"` result so BullMQ's own
 * `attempts`/`backoff` policy (set where the job is created, in `queue.ts`)
 * retries it. `sendEmail()` already writes an audit entry for every attempt —
 * sent, written to the mailbox, or failed — so delivery and failure recording
 * hold whichever process actually ran the send.
 *
 * **Where this runs is not a free choice in this codebase.** Every module on
 * the path from here to `sendEmail()` — this file, `send.ts`,
 * `@/lib/audit/log` — opens with `import "server-only"`, which throws
 * unconditionally unless the module graph is resolved under the `react-server`
 * package-export condition. Next.js's own dev/build pipeline sets that
 * condition; a bare `tsx`/`node` process does not, and (verified while
 * building this module) neither Node's `--conditions` flag nor a
 * `module.register()` resolve hook fixes it, because `tsx` compiles this file
 * to CommonJS and Node's CJS `require()` does not run through the ESM loader
 * hooks such a shim would install. **A standalone worker script is therefore
 * not viable here** — call `startEmailWorker()` from `instrumentation.ts`'s
 * `register()` (Next's documented once-at-boot hook, gated to
 * `process.env.NEXT_RUNTIME === "nodejs"`) so the worker lives inside the same
 * process as the Next server itself and inherits its module resolution. That
 * file does not exist yet and sits outside this build's owned paths — see this
 * build's reported blockers.
 *
 * Like `queue.ts`, the bullmq entry point below is a guarded dynamic import:
 * this module stays importable (and its export callable-and-rejecting) even
 * when the optional `ioredis` peer dependency is absent.
 */

import { env } from "@/env";

import { sendEmail } from "./send";
import type { EmailJobPayload } from "./queue";
import { EMAIL_QUEUE_NAME } from "./queue";
import type { EmailTemplateData, EmailTemplateName } from "./types";

/** Minimal shape used from the dynamically-imported `bullmq` module. */
interface BullmqJobLike {
  data: EmailJobPayload;
}

interface BullmqWorkerLike {
  on(event: "failed", listener: (job: BullmqJobLike | undefined, error: Error) => void): void;
  on(event: "error", listener: (error: Error) => void): void;
  close(): Promise<void>;
}

async function processJob(job: BullmqJobLike): Promise<void> {
  const { template, to, data, options } = job.data;
  // Already validated once by `queueEmail()` before the job was created; the
  // cast reflects that, not a new trust boundary.
  const result = await sendEmail(
    template,
    to,
    data as EmailTemplateData[EmailTemplateName],
    options,
  );
  if (result.status === "failed") {
    throw new Error(result.error ?? `Delivery of "${result.subject}" failed for an unknown reason.`);
  }
}

/**
 * Starts the worker. Rejects if `bullmq`/`ioredis` cannot be loaded or Redis
 * cannot be reached — the caller (the standalone script) decides what a
 * process that cannot do its one job should do about that.
 */
export async function startEmailWorker(concurrency = 5): Promise<BullmqWorkerLike> {
  const bullmq = await import("bullmq");

  const worker = new bullmq.Worker(EMAIL_QUEUE_NAME, (job) => processJob(job), {
    connection: { url: env.REDIS_URL, maxRetriesPerRequest: null },
    concurrency,
  }) as unknown as BullmqWorkerLike;

  worker.on("failed", (job, error) => {
    console.error(`Email job "${job?.data?.template ?? "unknown"}" failed:`, error.message);
  });
  worker.on("error", (error) => {
    console.error("Email worker connection error:", error.message);
  });

  return worker;
}
