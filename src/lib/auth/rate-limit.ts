import "server-only";

/**
 * A small fixed-window throttle for the login form.
 *
 * In-process and in-memory on purpose. Bille is a self-hosted single-node
 * application (one Next.js server, one Postgres, one Redis); a shared Redis
 * counter would buy nothing here except another failure mode, and the state it
 * protects — "how many times has this address been guessed in the last quarter
 * of an hour" — is worthless to persist across a restart.
 *
 * Cached on `globalThis` so a dev hot-reload does not silently reset the
 * counters mid-test.
 */

interface Window {
  count: number;
  /** Epoch ms at which this window ends. */
  resetAt: number;
}

declare global {
  var __billeLoginAttempts: Map<string, Window> | undefined;
}

const attempts: Map<string, Window> = (globalThis.__billeLoginAttempts ??= new Map());

export const LOGIN_MAX_ATTEMPTS = 8;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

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

/** Records an attempt against `key` and reports whether it may proceed. */
export function consumeLoginAttempt(key: string): RateLimitResult {
  const now = Date.now();
  sweep(now);

  const existing = attempts.get(key);
  const window =
    existing && existing.resetAt > now ? existing : { count: 0, resetAt: now + LOGIN_WINDOW_MS };

  window.count += 1;
  attempts.set(key, window);

  const allowed = window.count <= LOGIN_MAX_ATTEMPTS;
  return {
    allowed,
    remaining: Math.max(0, LOGIN_MAX_ATTEMPTS - window.count),
    retryAfterSeconds: allowed ? 0 : Math.ceil((window.resetAt - now) / 1000),
  };
}

/** Clears the counter after a successful sign-in. */
export function clearLoginAttempts(key: string): void {
  attempts.delete(key);
}
