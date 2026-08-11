import "server-only";

import { headers } from "next/headers";

import { env } from "@/env";

/**
 * Fixed-window throttles for the unauthenticated endpoints a script could
 * otherwise hammer.
 *
 * **Two storage backends, on purpose.**
 *
 * `consumeLoginAttempt` / `consumeSignupAttempt` persist their counters in
 * Postgres (`rate_limit_windows`). These are the credential-guessing and
 * spam-account buckets, where losing the count is a *security* failure. They
 * used to be in-memory on the stated assumption of "a self-hosted single-node
 * application" — an assumption that does not survive this app's actual
 * deployment: Render's free plan stops the container after ~15 minutes without
 * traffic, taking every counter with it, so an attacker only had to outlast
 * the idle timer (or trigger a redeploy) to get a fresh budget. A row in
 * Postgres survives the sleep, and survives a second instance appearing.
 *
 * `consumeAttempt` / `clearAttempts` — the generic pair — stay **in-memory**,
 * and every remaining caller of them is deliberate: the landing preview
 * (600/min, fired on a keystroke debounce), the Google OAuth callback, and the
 * landing claim. These are abuse dampers, not credential guards; a reset on
 * restart is an inconvenience rather than a hole. Putting them in Postgres
 * would mean a row write per keystroke, which is the same per-command metering
 * problem that made this codebase abandon Redis in the first place — just
 * moved to a different bill.
 *
 * If you add a bucket: does losing the count let someone in? Postgres. Does it
 * just let someone be briefly annoying? Memory.
 *
 * The in-memory map is cached on `globalThis` so a dev hot-reload does not
 * silently reset the counters mid-test. Both backends key by
 * `${bucket}:${key}` so unrelated buckets never collide.
 */

interface Window {
  count: number;
  /** Epoch ms at which this window ends. */
  resetAt: number;
}

declare global {
  var __billeRateLimitAttempts: Map<string, Window> | undefined;
}

const attempts: Map<string, Window> = (globalThis.__billeRateLimitAttempts ??= new Map());

export const LOGIN_MAX_ATTEMPTS = 8;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

/** Self-serve owner/business signup — spam-account creation, not credential
 * guessing, so a coarser per-IP budget is enough. */
export const SIGNUP_MAX_ATTEMPTS = 5;
export const SIGNUP_WINDOW_MS = 15 * 60 * 1000;

/** Drops expired windows so the map cannot grow without bound. */
function sweep(now: number): void {
  if (attempts.size < 512) return;
  for (const [key, window] of attempts) {
    if (window.resetAt <= now) attempts.delete(key);
  }
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Whole seconds until the window resets. Zero when `allowed`. */
  retryAfterSeconds: number;
}

/** Records an attempt against `key` within `bucket` and reports whether it may proceed. */
export function consumeAttempt(
  bucket: string,
  key: string,
  maxAttempts: number,
  windowMs: number,
): RateLimitResult {
  const now = Date.now();
  sweep(now);

  const mapKey = `${bucket}:${key}`;
  const existing = attempts.get(mapKey);
  const window = existing && existing.resetAt > now ? existing : { count: 0, resetAt: now + windowMs };

  window.count += 1;
  attempts.set(mapKey, window);

  const allowed = window.count <= maxAttempts;
  return {
    allowed,
    remaining: Math.max(0, maxAttempts - window.count),
    retryAfterSeconds: allowed ? 0 : Math.ceil((window.resetAt - now) / 1000),
  };
}

/** Clears the counter for `key` within `bucket` — e.g. after a successful sign-in. */
export function clearAttempts(bucket: string, key: string): void {
  attempts.delete(`${bucket}:${key}`);
}

/* -------------------------------------------------------------------------- */
/* Durable buckets — Postgres-backed, for the counters that must survive      */
/* -------------------------------------------------------------------------- */

/**
 * The whole durable throttle, in one statement.
 *
 * `insert … on conflict do update` makes claim-and-increment atomic, so two
 * concurrent login attempts can never both read `count = 7` and both decide
 * they are allowed. The `case` in the update is what implements the fixed
 * window without a separate read: a row whose `reset_at` has already passed is
 * overwritten as if it were absent (count back to 1, new window), and a row
 * still inside its window is incremented.
 *
 * Returns the post-increment state, which is all the caller needs.
 *
 * Never throws outward: if the database is unreachable the request is
 * **allowed** rather than blocked. That is the deliberate direction to fail —
 * a Postgres outage must not lock every user out of signing in, and an
 * attacker who can take Postgres down has a bigger lever than the login form
 * already. The event is logged so it is not silent.
 */
async function consumeDurable(
  bucket: string,
  key: string,
  maxAttempts: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const mapKey = `${bucket}:${key}`;

  try {
    const { pgClient } = await import("@/db/client");
    const windowSeconds = Math.ceil(windowMs / 1000);

    // `retry_after_seconds` is computed in SQL rather than from a returned
    // timestamp on purpose: it keeps the arithmetic on the one clock that
    // matters (Postgres's `now()`, which is also what the `case` branches
    // compare against) and avoids depending on how the driver maps
    // `timestamptz` into JS. An earlier version did `row.reset_at.getTime()`
    // and threw `getTime is not a function` — which the catch below then
    // swallowed into "allow the request", silently disabling the throttle.
    // Integers cross the boundary unambiguously; dates do not.
    const [row] = await pgClient<{ count: number; retry_after_seconds: number }[]>`
      insert into rate_limit_windows (key, count, reset_at)
      values (${mapKey}, 1, now() + make_interval(secs => ${windowSeconds}))
      on conflict (key) do update set
        count = case
          when rate_limit_windows.reset_at <= now() then 1
          else rate_limit_windows.count + 1
        end,
        reset_at = case
          when rate_limit_windows.reset_at <= now()
            then now() + make_interval(secs => ${windowSeconds})
          else rate_limit_windows.reset_at
        end
      returning
        count,
        greatest(1, ceil(extract(epoch from (reset_at - now()))))::int as retry_after_seconds
    `;

    if (!row) throw new Error("rate_limit_windows upsert returned no row");

    const allowed = row.count <= maxAttempts;
    return {
      allowed,
      remaining: Math.max(0, maxAttempts - row.count),
      retryAfterSeconds: allowed ? 0 : row.retry_after_seconds,
    };
  } catch (error) {
    console.error(
      `Durable rate limit unavailable for "${mapKey}" — allowing the request. ` +
        "Throttling is degraded until the database recovers.",
      error,
    );
    return { allowed: true, remaining: maxAttempts, retryAfterSeconds: 0 };
  }
}

/**
 * Drops expired rows. Called opportunistically from `clearLoginAttempts` (i.e.
 * on successful sign-in) rather than on a timer — there is no resident process
 * to hold a timer any more, and a successful login is a natural, low-frequency
 * moment to tidy up. Best-effort: a failure here is not the caller's problem.
 */
async function sweepDurable(): Promise<void> {
  try {
    const { pgClient } = await import("@/db/client");
    await pgClient`delete from rate_limit_windows where reset_at <= now() - interval '1 hour'`;
  } catch {
    // Housekeeping only. The `case` in `consumeDurable` already treats an
    // expired row as absent, so a table that never gets swept is correct,
    // merely larger than it needs to be.
  }
}

/** Records a login attempt against `key` and reports whether it may proceed. */
export async function consumeLoginAttempt(key: string): Promise<RateLimitResult> {
  return consumeDurable("login", key, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MS);
}

/** Clears the login counter after a successful sign-in, and tidies expired rows. */
export async function clearLoginAttempts(key: string): Promise<void> {
  try {
    const { pgClient } = await import("@/db/client");
    await pgClient`delete from rate_limit_windows where key = ${`login:${key}`}`;
  } catch (error) {
    console.error(`Could not clear the login throttle for "${key}".`, error);
  }
  await sweepDurable();
}

/** Records a signup attempt against `key` (the requester's IP) and reports whether it may proceed. */
export async function consumeSignupAttempt(key: string): Promise<RateLimitResult> {
  return consumeDurable("signup", key, SIGNUP_MAX_ATTEMPTS, SIGNUP_WINDOW_MS);
}

/**
 * The requester's IP for throttle keying, read from the trusted right end of
 * `X-Forwarded-For`.
 *
 * `X-Forwarded-For` is `client, proxy1, proxy2, …`: each proxy *appends* the
 * address it received the request from, so the entries our own infrastructure
 * wrote are the rightmost ones and anything the client itself sent is pushed to
 * the left. Reading `TRUSTED_PROXY_HOPS` positions from the right lands on the
 * IP the outermost trusted proxy actually observed; taking `[0]` — the old
 * behaviour — read whatever the client put in the header, so an attacker only
 * had to vary `X-Forwarded-For` each request to get a fresh counter and walk
 * straight past the login/signup throttle.
 *
 * Falls back to `x-real-ip`, then a single shared `"unknown"` bucket. A shared
 * bucket over-throttles (everyone with no resolvable IP shares one counter),
 * which fails safe — the opposite of the bypass above.
 */
export async function requesterIp(): Promise<string> {
  const h = await headers();
  const hops = env.TRUSTED_PROXY_HOPS;

  // hops === 0 means no trusted proxy writes the header, so it is entirely
  // client-controlled and must not be read at all.
  if (hops >= 1) {
    const parts = (h.get("x-forwarded-for") ?? "")
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part !== "");
    if (parts.length > 0) {
      // hops positions from the right — the IP the outermost trusted proxy
      // observed. Clamped to 0 so a chain shorter than the configured hop
      // count degrades to the leftmost real entry rather than throwing.
      return parts[Math.max(0, parts.length - hops)] as string;
    }
  }

  return h.get("x-real-ip")?.trim() || "unknown";
}
