import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { db } from "@/db/client";

import { createUser } from "../support/fixtures";

describe("account-token rollout and consumption", () => {
  it("grandfathers existing users once, leaves later users unverified, and consumes a token once", async () => {
    // This is a disposable integration database. Recreate the lazily-owned
    // table so the test is independent of which spec file ran before it.
    await db.execute(sql`drop table if exists account_tokens`);
    const existing = await createUser();
    const {
      consumeAccountToken,
      createAccountToken,
      isEmailVerified,
      prepareAccountTokenStore,
    } = await import("@/lib/accounts/store");

    await prepareAccountTokenStore();
    expect(await isEmailVerified(existing.id, existing.email)).toBe(true);

    const newcomer = await createUser();
    expect(await isEmailVerified(newcomer.id, newcomer.email)).toBe(false);

    const { row } = await createAccountToken({
      kind: "verify_email",
      email: newcomer.email,
      userId: newcomer.id,
      ttlMs: 60_000,
    });
    const results = await Promise.all([
      consumeAccountToken(row.id),
      consumeAccountToken(row.id),
    ]);

    expect(results.sort()).toEqual([false, true]);
    expect(await isEmailVerified(newcomer.id, newcomer.email)).toBe(true);
  });
});
