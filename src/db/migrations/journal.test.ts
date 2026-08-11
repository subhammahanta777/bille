import { describe, expect, it } from "vitest";

import journal from "./meta/_journal.json";

/**
 * A migration is only ever applied if its journal `when` is greater than the
 * `created_at` of the most recently applied migration.
 *
 * drizzle-orm's migrator does not track migrations individually. It reads one
 * row — the newest `created_at` in `drizzle.__drizzle_migrations` — and then
 * applies every migration whose `when` is larger than it. A migration stamped
 * earlier than one already applied is therefore skipped **permanently**, and
 * nothing reports it: `drizzle-kit migrate` prints "migrations applied
 * successfully" because, as far as it is concerned, there was nothing to do.
 *
 * This is not hypothetical. 0008 (`when` 1786441740903) and 0009
 * (1786459688290) were both stamped earlier than 0007 (1786467912308). Every
 * production deploy skipped them silently, which left `documents` without
 * `layout_template_key` — so every document insert failed with Postgres 42703
 * and the product could not create the thing it exists to create. It also left
 * `rate_limit_windows` absent, quietly disabling the login throttle.
 *
 * It hid for so long because a *fresh* database has no rows in
 * `__drizzle_migrations` at all, so the migrator applies everything regardless
 * of order. Local development and this test suite both build from scratch every
 * run, so both were always green while production drifted.
 *
 * Hence this test, which needs no database: the invariant is a property of the
 * journal file alone.
 */
describe("migration journal", () => {
  const entries = journal.entries;

  it("has entries", () => {
    expect(entries.length).toBeGreaterThan(0);
  });

  it("stamps the newest migration later than every earlier one", () => {
    // The property that actually matters: a newly added migration must be
    // reachable on an already-migrated database. Anything else is unrunnable
    // the moment it is committed.
    const newest = entries[entries.length - 1]!;
    const highestBefore = Math.max(...entries.slice(0, -1).map((e) => e.when));

    expect(
      newest.when,
      `Migration "${newest.tag}" is stamped ${newest.when}, which is not later than ` +
        `${highestBefore}. drizzle would skip it on every already-migrated database ` +
        `— silently. Raise its "when" in meta/_journal.json above ${highestBefore}.`,
    ).toBeGreaterThan(highestBefore);
  });

  it("keeps idx contiguous and in order", () => {
    entries.forEach((entry, i) => {
      expect(entry.idx, `entry ${i} (${entry.tag}) has idx ${entry.idx}`).toBe(i);
    });
  });

  /**
   * Not asserted: that the whole history is monotonic. Two entries already
   * violate that and are repaired by 0010 rather than by rewriting stamps that
   * production has recorded. Fixing history would mean editing migrations that
   * have already run, which is a worse trade than carrying a documented repair.
   */
  it("documents the known historical inversion so it is not mistaken for drift", () => {
    const inversions = entries
      .filter((entry, i) => i > 0 && entry.when < Math.max(...entries.slice(0, i).map((e) => e.when)))
      .map((e) => e.tag);

    expect(inversions).toEqual(["0008_pale_quasimodo", "0009_naive_reptil"]);
  });
});
