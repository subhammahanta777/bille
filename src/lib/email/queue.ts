import "server-only";

/**
 * The BullMQ queue that sits in front of `sendEmail()`.
 *
 * `queueEmail()` is the door every caller that must not block on an SMTP round
 * trip uses — a document "send" action, an invitation, a scheduled reminder.
 * The job it enqueues carries everything `sendEmail()` needs, JSON-serialised
 * (money is already `{amount, currency}`, attachments are already base64), and
 * `worker.ts` is the other end that actually calls `sendEmail()`.
 *
 * `attempts: 5` with exponential backoff starting at 30s means a mail server
 * that is down for a few minutes — the common case — recovers before the job
 * gives up, which is the whole point of putting a queue between the app and an
 * SMTP socket: **a transient outage must not lose an invoice.**
 *
 * BullMQ's Redis client is `ioredis`, an *optional* peer dependency this
 * install does not carry — `bullmq`'s own module graph does a bare
 * `require("ioredis")` the moment any of its classes are imported, so even
 * constructing a `Queue` throws `MODULE_NOT_FOUND` in that state. Every entry
 * point into bullmq here is therefore a **dynamic** `import("bullmq")` inside
 * a try/catch: when it fails — module missing, or Redis genuinely unreachable
 * — `queueEmail()` falls back to sending the message inline instead of losing
 * it, exactly the behaviour `QueueResult`'s own doc comment already promises.
 *
 * That try/catch only ever ran at *runtime*, though — it did nothing about
 * webpack/Turbopack statically tracing a dynamic `import("bullmq")` at
 * *build* time and following that trace straight into `require("ioredis")`,
 * which failed the production build outright with "Module not found: Can't
 * resolve 'ioredis'" before this function was ever called. `next.config.ts`'s
 * `serverExternalPackages: ["bullmq", "ioredis"]` is the fix — it is Next's
 * documented mechanism for exactly this shape of dependency (the same one
 * `puppeteer`, `pg` and `bcrypt` need, and get by default), telling the
 * bundler to leave both packages as native `require`s resolved by Node at
 * call time instead of bundling them, which is what lets the try/catch below
 * actually be the thing that decides what happens when `ioredis` is absent.
 */

import { env } from "@/env";

import { sendEmail } from "./send";
import { parseTemplateData } from "./templates";
import type {
  EmailRecipient,
  EmailTemplateData,
  EmailTemplateName,
  QueueResult,
  SendEmailOptions,
} from "./types";

export const EMAIL_QUEUE_NAME = "email";

/** What survives the JSON round trip into and out of Redis. */
export interface EmailJobPayload {
  template: EmailTemplateName;
  to: EmailRecipient | readonly EmailRecipient[];
  data: unknown;
  options: SendEmailOptions;
}

/** Minimal shape used from the dynamically-imported `bullmq` module. */
interface BullmqQueueLike {
  add(
    name: string,
    data: EmailJobPayload,
    opts: Record<string, unknown>,
  ): Promise<{ id?: string }>;
  close(): Promise<void>;
}

let cachedQueue: BullmqQueueLike | null = null;
let importFailed = false;

/**
 * The queue, constructed on first use and cached on `globalThis` for the same
 * hot-reload reason `db/client.ts` caches its pool. Returns `null` — never
 * throws — when bullmq cannot be loaded or Redis cannot be reached, which is
 * the caller's cue to fall back to an inline send.
 */
export async function getEmailQueue(): Promise<BullmqQueueLike | null> {
  if (cachedQueue) return cachedQueue;
  if (importFailed) return null;

  try {
    const bullmq = await import("bullmq");
    const queue = new bullmq.Queue(EMAIL_QUEUE_NAME, {
      connection: { url: env.REDIS_URL, maxRetriesPerRequest: null },
    });
    // A queue that cannot reach Redis at all fails fast here rather than on
    // the first `.add()`, so a broken REDIS_URL degrades to inline sending
    // instead of hanging the caller for bullmq's connection retry policy.
    await queue.waitUntilReady();
    cachedQueue = queue;
    return queue;
  } catch (error) {
    importFailed = true;
    console.error(
      "Email queue unavailable — falling back to sending inline. " +
        "Most likely cause: the optional `ioredis` package is not installed.",
      error,
    );
    return null;
  }
}

/** Retry policy: five attempts, exponential backoff starting at 30 seconds. */
const JOB_OPTIONS = {
  attempts: 5,
  backoff: { type: "exponential", delay: 30_000 },
  removeOnComplete: { age: 60 * 60 * 24 * 7 },
  removeOnFail: { age: 60 * 60 * 24 * 30 },
} as const;

/**
 * Enqueue a message for background delivery, or send it immediately when the
 * queue is unavailable. Data is validated against the template's schema before
 * it goes anywhere, so a bad caller fails loudly here rather than as an
 * unreadable job payload discovered by the worker later.
 */
export async function queueEmail<K extends EmailTemplateName>(
  template: K,
  to: EmailRecipient | readonly EmailRecipient[],
  data: EmailTemplateData[K],
  options: SendEmailOptions = {},
): Promise<QueueResult> {
  const validated = parseTemplateData(template, data);
  const queue = await getEmailQueue();

  if (queue) {
    try {
      const job = await queue.add(
        template,
        { template, to, data: validated, options },
        JOB_OPTIONS,
      );
      return { status: "queued", jobId: job.id ?? null, error: null };
    } catch (error) {
      console.error("Failed to enqueue email job, sending inline instead.", error);
      // Falls through to the inline send below.
    }
  }

  const result = await sendEmail(template, to, validated, options);
  if (result.status === "failed") {
    return { status: "failed", jobId: null, error: result.error };
  }
  return { status: result.status, jobId: null, error: null };
}

/** Closes the cached connection. Only the worker process needs this, on shutdown. */
export async function closeEmailQueue(): Promise<void> {
  if (cachedQueue) {
    await cachedQueue.close();
    cachedQueue = null;
  }
}
