import "server-only";

/**
 * The door every caller uses to send mail.
 *
 * `queueEmail()` sends **inline** and, only if that fails, writes the message
 * to the `email_outbox` table so `/api/cron` can retry it later. The name is
 * unchanged because the contract callers depend on is unchanged: hand it a
 * template and a recipient, and either it goes out now or it is durably
 * recorded to go out soon — it is never silently dropped, and it never throws
 * for a delivery failure.
 *
 * **Why this is no longer a queue.** This used to enqueue into BullMQ, backed
 * by Redis, with a resident worker on the other end. That is the right design
 * for a self-hosted node with its own Redis — and the wrong one here. This app
 * deploys to Render's free plan (which sleeps the container after ~15 minutes
 * of no traffic, so a resident worker is not resident) against Upstash (which
 * meters every Redis command, and where BullMQ's idle blocking-poll plus its
 * 30-second stalled-job check burned the entire monthly allowance without
 * processing a single job). Postgres is already in this app, already durable,
 * survives the sleep, and is not billed per command.
 *
 * The retry policy that mattered — "a transient SMTP outage must not lose an
 * invoice" — is preserved by the outbox and its exponential backoff below.
 * What is genuinely lost is sub-second handoff: a slow SMTP server now blocks
 * the request that triggered the send. That is an acceptable trade at this
 * size, and the fix if it ever stops being one is a real worker process on a
 * paid plan, not Redis on a free one.
 */

import { eq, inArray, lte } from "drizzle-orm";

import { db } from "@/db/client";
import { emailOutbox } from "@/db/schema";

import { sendEmail } from "./send";
import { parseTemplateData } from "./templates";
import type {
  EmailRecipient,
  EmailTemplateData,
  EmailTemplateName,
  QueueResult,
  SendEmailOptions,
} from "./types";

/** What a row's `payload` column holds. Exactly `sendEmail()`'s arguments after the template. */
interface OutboxPayload {
  to: EmailRecipient | readonly EmailRecipient[];
  data: unknown;
  options: SendEmailOptions;
}

/**
 * Five attempts total, backing off 1m → 5m → 25m → 2h. Roughly the reach of
 * the old BullMQ policy (five attempts from a 30s base), stretched because the
 * drain is driven by a cron tick rather than a resident worker: there is no
 * point scheduling a retry sooner than the next tick can service it.
 */
const MAX_ATTEMPTS = 5;
const BACKOFF_BASE_MS = 60_000;

function backoffMs(attempts: number): number {
  return BACKOFF_BASE_MS * 5 ** Math.max(0, attempts - 1);
}

/**
 * Send `template` to `to`, falling back to the outbox if delivery fails.
 *
 * Data is validated against the template's schema first, so a bad caller fails
 * loudly here rather than as an unreadable row discovered by the drain later.
 * A validation error is a programming mistake and still throws; a *delivery*
 * failure does not.
 */
export async function queueEmail<K extends EmailTemplateName>(
  template: K,
  to: EmailRecipient | readonly EmailRecipient[],
  data: EmailTemplateData[K],
  options: SendEmailOptions,
): Promise<QueueResult> {
  const validated = parseTemplateData(template, data);

  let result: Awaited<ReturnType<typeof sendEmail>>;
  try {
    result = await sendEmail(template, to, validated, options);
  } catch (error) {
    // `sendEmail` reports failure by return value, but a thrown error (a DNS
    // failure inside nodemailer, a bug in a template) must not lose the
    // message either — treat it exactly like a reported failure.
    result = {
      status: "failed",
      error: error instanceof Error ? error.message : String(error),
      subject: template,
    } as Awaited<ReturnType<typeof sendEmail>>;
  }

  if (result.status !== "failed") {
    return { status: result.status, jobId: null, error: null };
  }

  // Delivery failed. Park it rather than report it lost.
  try {
    const [row] = await db
      .insert(emailOutbox)
      .values({
        template,
        payload: { to, data: validated, options } satisfies OutboxPayload,
        lastError: result.error ?? null,
        nextAttemptAt: new Date(Date.now() + backoffMs(1)),
        attempts: 1,
      })
      .returning({ id: emailOutbox.id });

    return { status: "queued", jobId: row?.id ?? null, error: null };
  } catch (error) {
    // The database is down too. Nothing left to fall back to — tell the
    // caller the truth so it can surface a real error to the user.
    console.error("Email delivery failed and could not be written to the outbox.", error);
    return { status: "failed", jobId: null, error: result.error };
  }
}

export interface OutboxDrainResult {
  attempted: number;
  sent: number;
  failed: number;
  /** Rows that exhausted `MAX_ATTEMPTS` on this run and were given up on. */
  abandoned: number;
}

/**
 * Retries every outbox row that is due. Called by `/api/cron`.
 *
 * Rows are claimed with `for update skip locked` inside a transaction, so two
 * overlapping cron runs (a manual trigger racing the schedule) can never send
 * the same message twice — the second run simply sees no rows to claim.
 *
 * `limit` bounds the work one tick will do: a backlog drains over several
 * ticks rather than holding one request open through hundreds of SMTP round
 * trips.
 */
export async function drainEmailOutbox(limit = 25): Promise<OutboxDrainResult> {
  const summary: OutboxDrainResult = { attempted: 0, sent: 0, failed: 0, abandoned: 0 };

  const due = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(emailOutbox)
      .where(lte(emailOutbox.nextAttemptAt, new Date()))
      .orderBy(emailOutbox.nextAttemptAt)
      .limit(limit)
      .for("update", { skipLocked: true });

    // Push the claimed rows out of reach of a concurrent run for the duration
    // of this one. Whatever happens below overwrites this.
    if (rows.length > 0) {
      await tx
        .update(emailOutbox)
        .set({ nextAttemptAt: new Date(Date.now() + backoffMs(MAX_ATTEMPTS)) })
        .where(
          inArray(
            emailOutbox.id,
            rows.map((r) => r.id),
          ),
        );
    }
    return rows;
  });

  for (const row of due) {
    summary.attempted += 1;
    const payload = row.payload as OutboxPayload;

    let error: string | null = null;
    try {
      const result = await sendEmail(
        row.template as EmailTemplateName,
        payload.to,
        payload.data as EmailTemplateData[EmailTemplateName],
        payload.options,
      );
      if (result.status === "failed") error = result.error ?? "Unknown delivery failure.";
    } catch (thrown) {
      error = thrown instanceof Error ? thrown.message : String(thrown);
    }

    if (error === null) {
      await db.delete(emailOutbox).where(eq(emailOutbox.id, row.id));
      summary.sent += 1;
      continue;
    }

    const attempts = row.attempts + 1;
    if (attempts >= MAX_ATTEMPTS) {
      // Give up, but keep the row: an operator needs to be able to see what
      // never went out and why. Parked far enough in the future that the
      // drain will not pick it up again.
      await db
        .update(emailOutbox)
        .set({
          attempts,
          lastError: error,
          nextAttemptAt: new Date("9999-01-01T00:00:00Z"),
        })
        .where(eq(emailOutbox.id, row.id));
      summary.abandoned += 1;
      console.error(
        `Email "${row.template}" abandoned after ${attempts} attempts (outbox row ${row.id}): ${error}`,
      );
      continue;
    }

    await db
      .update(emailOutbox)
      .set({ attempts, lastError: error, nextAttemptAt: new Date(Date.now() + backoffMs(attempts)) })
      .where(eq(emailOutbox.id, row.id));
    summary.failed += 1;
  }

  return summary;
}
