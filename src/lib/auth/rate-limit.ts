import "server-only";

import { headers } from "next/headers";

import { env } from "@/env";

/**
 * A small fixed-window throttle, shared by every unauthenticated
 * account-lifecycle endpoint that a script could otherwise hammer: login,
 * and self-serve owner signup (`createOwnerAction` in
 * `@/lib/accounts/setup-actions`).
 *
 * In-process and in-memory on purpose. Finvoyce is a self-hosted single-node
 * application (one Next.js server, one Postgres, one Redis); a shared Redis
 * counter would buy nothing here except another failure mode, and the state it
 * protects — "how many times has this been attempted in the last N minutes" —
 * is worthless to persist across a restart.
 *
 * Cached on `globalThis` so a dev hot-reload does not silently reset the
 * counters mid-test. Keyed by `${bucket}:${key}` so unrelated buckets (login
 * vs. signup) never share or collide on the same counter.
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

/** Records a login attempt against `key` and reports whether it may proceed. */
export function consumeLoginAttempt(key: string): RateLimitResult {
  return consumeAttempt("login", key, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MS);
}

/** Clears the login counter after a successful sign-in. */
export function clearLoginAttempts(key: string): void {
  clearAttempts("login", key);
}

/** Records a signup attempt against `key` (the requester's IP) and reports whether it may proceed. */
export function consumeSignupAttempt(key: string): RateLimitResult {
  return consumeAttempt("signup", key, SIGNUP_MAX_ATTEMPTS, SIGNUP_WINDOW_MS);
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
