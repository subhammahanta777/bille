/**
 * `src/lib/documents/numbering.ts`'s whole reason to exist: "Two concurrent
 * 'issue this invoice' clicks therefore serialise on that row and receive 7
 * and 8 — never 7 twice, and never 7 and 9." A unit test cannot exercise
 * that — there is no real row lock without a real Postgres — so this fires
 * genuinely concurrent transactions at it and checks the sequence values that
 * come back are a contiguous run with no repeats, plus that a rolled-back
 * transaction hands its number back rather than leaving a permanent gap.
 */
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "@/db/client";
import * as schema from "@/db/schema";
import { allocateNumber, peekNextNumber } from "@/lib/documents/numbering";

import { integrationDatabaseUrl } from "../support/env";
import { createBusiness } from "../support/fixtures";

describe("atomic document numbering under real concurrency", () => {
  const CONCURRENCY = 40;

  // A dedicated, wider pool than the app's own (capped at 5 in non-production,
  // see src/db/client.ts) so this test can actually hold many transactions
  // open at once instead of mostly queueing at the connection pool rather
  // than contending on the row lock the module doc describes.
  const pool = postgres(integrationDatabaseUrl, { max: CONCURRENCY, onnotice: () => {} });
  const pooledDb = drizzle(pool, { schema });

  afterAll(async () => {
    await pool.end({ timeout: 5 });
  });

  it("produces exactly one allocation per caller, with no duplicate and no gap", async () => {
    const businessId = (await createBusiness()).id;
    const results = await Promise.all(
      Array.from({ length: CONCURRENCY }, () =>
        pooledDb.transaction((tx) => allocateNumber("invoice", businessId, tx)),
      ),
    );

    const values = results.map((r) => r.sequenceValue).sort((a, b) => a - b);
    const contiguousFromOne = Array.from({ length: CONCURRENCY }, (_, i) => i + 1);
    expect(values).toEqual(contiguousFromOne);

    // Every rendered number ("INV-26-001", …) is therefore distinct too.
    expect(new Set(results.map((r) => r.number)).size).toBe(CONCURRENCY);
  });

  it("gives the number back when the transaction that allocated it rolls back", async () => {
    const businessId = (await createBusiness()).id;
    const before = await peekNextNumber("estimate", businessId);

    await expect(
      db.transaction(async (tx) => {
        await allocateNumber("estimate", businessId, tx);
        throw new Error("simulated failure writing the document");
      }),
    ).rejects.toThrow("simulated failure writing the document");

    // Nothing was actually consumed — the next peek sees the same number the
    // failed attempt saw.
    expect(await peekNextNumber("estimate", businessId)).toBe(before);

    const allocated = await allocateNumber("estimate", businessId);
    expect(allocated.number).toBe(before);
  });
});
