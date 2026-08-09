import { describe, expect, it } from "vitest";

import { withAdvisoryLock } from "./scheduler";

/**
 * `withAdvisoryLock` is the whole of the double-fire guard `runDueGeneration`
 * builds on top of a real `pg_try_advisory_xact_lock` — see the doc comment
 * at the top of `./scheduler.ts` for why the guard is tested here, with a
 * fake lock, rather than against a real database or `generateDueInvoices`
 * itself (which pulls in `server-only` and cannot be imported outside a
 * Next.js request in the first place).
 */
describe("withAdvisoryLock", () => {
  it("runs the task once when the lock is free", async () => {
    let calls = 0;
    const outcome = await withAdvisoryLock(
      async () => true,
      async () => {
        calls += 1;
        return "generated";
      },
    );

    expect(outcome).toEqual({ ran: true, result: "generated" });
    expect(calls).toBe(1);
  });

  it("does not run the task at all when the lock is already held", async () => {
    let calls = 0;
    const outcome = await withAdvisoryLock(
      async () => false,
      async () => {
        calls += 1;
        return "generated";
      },
    );

    expect(outcome).toEqual({ ran: false });
    expect(calls).toBe(0);
  });

  it("the double-fire case: two concurrent calls sharing one lock run the task exactly once", async () => {
    // Stands in for the real guard: `locked` is what `pg_try_advisory_xact_lock`
    // would report — true for whichever caller reaches it first, false for
    // every other caller until the lock is released.
    let locked = false;
    let calls = 0;

    const tryLock = async () => {
      if (locked) return false;
      locked = true;
      return true;
    };
    const generate = async () => {
      calls += 1;
      // A real generation run does real work between acquiring the lock and
      // returning; yielding here is what would let a second, truly
      // concurrent caller's `tryLock` race in if the guard didn't hold.
      await new Promise((resolve) => setTimeout(resolve, 5));
      return ["doc-1"];
    };

    const [a, b] = await Promise.all([
      withAdvisoryLock(tryLock, generate),
      withAdvisoryLock(tryLock, generate),
    ]);

    expect(calls).toBe(1);
    const ranCount = [a.ran, b.ran].filter(Boolean).length;
    expect(ranCount).toBe(1);
    // Whichever one ran produced the one invoice; the other reports skipped.
    const ranOutcome = a.ran ? a : b;
    expect(ranOutcome).toEqual({ ran: true, result: ["doc-1"] });
  });

  it("a later, non-overlapping call runs again once the lock has been released", async () => {
    let locked = false;
    let calls = 0;
    const tryLock = async () => {
      if (locked) return false;
      locked = true;
      return true;
    };
    const task = async () => {
      calls += 1;
      locked = false; // released when the (fake) transaction commits
      return calls;
    };

    const first = await withAdvisoryLock(tryLock, task);
    const second = await withAdvisoryLock(tryLock, task);

    expect(first).toEqual({ ran: true, result: 1 });
    expect(second).toEqual({ ran: true, result: 2 });
    expect(calls).toBe(2);
  });
});
