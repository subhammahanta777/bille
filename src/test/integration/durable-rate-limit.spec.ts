/**
 * The Postgres-backed login/signup throttle (`@/lib/auth/rate-limit`).
 *
 * These counters moved out of an in-process `Map` because this app deploys to
 * a host that stops the container after ~15 minutes of no traffic, which took
 * every counter with it — credential guessing only had to outlast the idle
 * timer to get a fresh budget. The property under test is therefore *not* "a
 * counter increments"; it is that the counter lives somewhere that survives
 * the process, and that concurrent attempts cannot both slip through.
 *
 * Needs the real database on purpose: the entire correctness argument is the
 * atomicity of `insert … on conflict do update`, which is a property of
 * Postgres. A stubbed client would only ever test the stub.
 */
import { describe, expect, it } from "vitest";

import { pgClient } from "@/db/client";
import {
  LOGIN_MAX_ATTEMPTS,
  SIGNUP_MAX_ATTEMPTS,
  clearLoginAttempts,
  consumeLoginAttempt,
  consumeSignupAttempt,
} from "@/lib/auth/rate-limit";

/** A fresh key per test, so runs never inherit a previous run's window. */
function uniqueKey(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2)}`;
}

describe("durable rate limit", () => {
  it("allows exactly the budget, then blocks with a positive retry-after", async () => {
    const key = uniqueKey("login");

    for (let i = 0; i < LOGIN_MAX_ATTEMPTS; i++) {
      const result = await consumeLoginAttempt(key);
      expect(result.allowed).toBe(true);
    }

    const blocked = await consumeLoginAttempt(key);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("persists the count in Postgres, not in process memory", async () => {
    const key = uniqueKey("login");
    await consumeLoginAttempt(key);
    await consumeLoginAttempt(key);

    // Read the row directly. If this throttle were still in-memory there would
    // be nothing here to find — which is precisely the failure that let a
    // sleeping container hand out a fresh budget.
    const [row] = await pgClient<{ count: number }[]>`
      select count from rate_limit_windows where key = ${`login:${key}`}
    `;
    expect(row?.count).toBe(2);
  });

  it("does not let concurrent attempts exceed the budget", async () => {
    const key = uniqueKey("signup");

    // Fire the whole budget plus four at once. A read-then-write would let
    // several of these read the same pre-increment count and all decide they
    // were allowed; the single-statement upsert cannot.
    const results = await Promise.all(
      Array.from({ length: SIGNUP_MAX_ATTEMPTS + 4 }, () => consumeSignupAttempt(key)),
    );

    expect(results.filter((r) => r.allowed)).toHaveLength(SIGNUP_MAX_ATTEMPTS);
  });

  it("clearLoginAttempts drops the counter so a successful sign-in resets the budget", async () => {
    const key = uniqueKey("login");
    for (let i = 0; i <= LOGIN_MAX_ATTEMPTS; i++) await consumeLoginAttempt(key);
    expect((await consumeLoginAttempt(key)).allowed).toBe(false);

    await clearLoginAttempts(key);

    expect((await consumeLoginAttempt(key)).allowed).toBe(true);
  });

  it("treats an elapsed window as a fresh one rather than a permanent block", async () => {
    const key = uniqueKey("login");
    await consumeLoginAttempt(key);

    // Age the window past its reset instead of sleeping through it.
    await pgClient`
      update rate_limit_windows
      set count = ${LOGIN_MAX_ATTEMPTS + 1}, reset_at = now() - interval '1 second'
      where key = ${`login:${key}`}
    `;

    const afterExpiry = await consumeLoginAttempt(key);
    expect(afterExpiry.allowed).toBe(true);
    expect(afterExpiry.remaining).toBe(LOGIN_MAX_ATTEMPTS - 1);
  });
});
