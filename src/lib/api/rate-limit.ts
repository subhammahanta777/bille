import "server-only";

/**
 * A fixed-window throttle per API token, same shape as
 * `src/lib/auth/rate-limit.ts`'s login throttle and for the same reason: Finvoyce
 * is a self-hosted single-node app, so an in-process `Map` is the whole
 * mechanism and a shared Redis counter would only add a second failure mode.
 * Not the same module, though — the key space (token id, not email/IP) and the
 * limit (a working integration polling every few seconds, not a login form) are
 * different enough to deserve their own counters.
 */

interface Window {
  count: number;
  resetAt: number;
}

declare global {
  var __billeApiRequests: Map<string, Window> | undefined;
}

const attempts: Map<string, Window> = (globalThis.__billeApiRequests ??= new Map());

export const API_RATE_LIMIT = 300;
export const API_RATE_WINDOW_MS = 60 * 1000;

function sweep(now: number): void {
  if (attempts.size < 1024) return;
  for (const [key, window] of attempts) {
    if (window.resetAt <= now) attempts.delete(key);
  }
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/** Records a request against `tokenId` and reports whether it may proceed. */
export function consumeApiRequest(tokenId: string): RateLimitResult {
  const now = Date.now();
  sweep(now);

  const existing = attempts.get(tokenId);
  const window =
    existing && existing.resetAt > now ? existing : { count: 0, resetAt: now + API_RATE_WINDOW_MS };

  window.count += 1;
  attempts.set(tokenId, window);

  const allowed = window.count <= API_RATE_LIMIT;
  return {
    allowed,
    remaining: Math.max(0, API_RATE_LIMIT - window.count),
    retryAfterSeconds: allowed ? 0 : Math.ceil((window.resetAt - now) / 1000),
  };
}
