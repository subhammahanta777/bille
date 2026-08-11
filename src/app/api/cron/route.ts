/**
 * `POST /api/cron` — the one scheduled tick that drives every background job.
 *
 * This replaces three resident BullMQ workers (email delivery, recurring
 * invoice generation, payment reminders) that were started from
 * `instrumentation.ts` and backed by Upstash Redis. That arrangement failed in
 * two directions at once:
 *
 *  - **It did not work.** Render's free plan stops the container after ~15
 *    minutes without traffic, so the "resident" workers were only resident
 *    while somebody was already using the app. The daily 07:00 reminder tick
 *    largely never fired, and BullMQ does not backfill a repeat it slept
 *    through.
 *  - **It was expensive.** Upstash meters every Redis command. BullMQ's idle
 *    blocking poll (~1 command per worker per 5s) plus its 30-second
 *    stalled-job check spent a 500k-command monthly allowance on doing
 *    nothing, and the rejection-retry storm that followed the cap being hit
 *    burned the rest.
 *
 * An external scheduler hitting this route fixes both: the request itself
 * wakes the container, and waiting costs nothing.
 *
 * ## Calling it
 *
 * Requires `Authorization: Bearer $CRON_SECRET`. With `CRON_SECRET` unset the
 * route is *absent* (404) rather than open — the same "unconfigured means the
 * feature does not exist" convention `/api/billing/*` and `/api/auth/google/*`
 * already follow. An unauthenticated caller cannot tell an unconfigured
 * deployment from a wrong secret, which is the point.
 *
 * Set it up as a Render Cron Job (or any scheduler that can send a header)
 * running **hourly**: recurring generation wants roughly its old poll
 * interval, and the reminder sweep and outbox drain are both cheap no-ops when
 * there is nothing to do. Reminders self-limit to once per rule per document
 * via their own dedup record, so an hourly tick does not mean hourly emails.
 *
 * ## Failure behaviour
 *
 * Each job is independent and isolated: one throwing does not stop the others,
 * and the response reports per-job outcomes. The response is always 200 when
 * the caller was authorised, even if a job failed — a scheduler that retries
 * on non-2xx would otherwise turn one broken tenant into a retry loop. Read
 * the body (and the logs) to see what actually happened.
 */

import { timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/**
 * Generation and delivery can genuinely take a while (a Chromium render plus
 * an SMTP round trip per auto-sent invoice). Well above the default, still
 * bounded so a wedged tick cannot hold a container slot indefinitely.
 */
export const maxDuration = 300;

/** Constant-time compare that does not leak length through an early return. */
function secretMatches(given: string, expected: string): boolean {
  const a = Buffer.from(given, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) {
    // Still burn a comparison so a wrong-length secret is not measurably
    // faster to reject than a right-length one.
    timingSafeEqual(b, b);
    return false;
  }
  return timingSafeEqual(a, b);
}

/**
 * Both sides are trimmed before comparing. That is not cosmetic: a secret
 * pasted into a hosting dashboard very often arrives with a trailing newline
 * or space, and an earlier version of this function trimmed only the incoming
 * header while comparing against the raw environment value — so a correct
 * secret with one stray character failed forever, and the 404 below gave no
 * hint why. Trimming a shared secret costs nothing (whitespace at either end
 * carries no entropy anyone intended).
 *
 * The `reason` is logged, never returned. A caller still cannot tell an
 * unconfigured deployment from a wrong secret — that ambiguity is deliberate —
 * but whoever owns the logs can, which is the difference between a five-minute
 * fix and an afternoon.
 */
function authorised(request: Request): boolean {
  const expected = process.env.CRON_SECRET?.trim();

  if (!expected) {
    console.error("[cron] refused: CRON_SECRET is not set. No background work will ever run.");
    return false;
  }
  if (expected.length < 16) {
    console.error(
      `[cron] refused: CRON_SECRET is only ${expected.length} characters; 16 is the minimum.`,
    );
    return false;
  }

  const header = request.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) {
    console.error(
      header === ""
        ? "[cron] refused: no Authorization header."
        : "[cron] refused: Authorization header is not a 'Bearer <secret>' token.",
    );
    return false;
  }

  const given = header.slice(prefix.length).trim();
  if (secretMatches(given, expected)) return true;

  // Lengths only — never any part of either value.
  console.error(
    `[cron] refused: bearer token did not match CRON_SECRET ` +
      `(received ${given.length} characters, expected ${expected.length}).`,
  );
  return false;
}

/** One job's outcome. `ok: false` carries the message rather than throwing out of the handler. */
type JobOutcome = { ok: true; result: unknown } | { ok: false; error: string };

async function run(name: string, job: () => Promise<unknown>): Promise<JobOutcome> {
  const startedAt = Date.now();
  try {
    const result = await job();
    console.log(`[cron] ${name} finished in ${Date.now() - startedAt}ms:`, JSON.stringify(result));
    return { ok: true, result };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[cron] ${name} failed after ${Date.now() - startedAt}ms:`, error);
    return { ok: false, error: message };
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!authorised(request)) {
    return new Response("Not found", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  const startedAt = Date.now();

  // Imported here, not at module scope: these pull in the database, the render
  // pipeline and the email stack, and nothing on an unauthorised request
  // should pay for loading them.
  const { runDueGeneration } = await import("@/lib/recurring/scheduler");
  const { evaluateAllReminders } = await import("@/lib/reminders/evaluate");
  const { drainEmailOutbox } = await import("@/lib/email/queue");

  // Sequential on purpose. Generation can produce auto-send emails, and
  // reminders can produce more — draining the outbox last gives this same tick
  // a chance to deliver anything the first two just parked, instead of leaving
  // it for an hour. Running them concurrently would also mean three
  // simultaneous Chromium renders on a 512 MB container.
  const recurring = await run("recurring", runDueGeneration);
  const reminders = await run("reminders", evaluateAllReminders);
  const outbox = await run("outbox", () => drainEmailOutbox());

  const body = {
    ok: recurring.ok && reminders.ok && outbox.ok,
    durationMs: Date.now() - startedAt,
    jobs: { recurring, reminders, outbox },
  };

  return new Response(JSON.stringify(body, null, 2), {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
