/**
 * A PayPal IPN retries a non-200 response for days, and
 * `pay/[token]/paypal-ipn/route.ts` always answers 200 — so the same verified
 * notification (same `txn_id`) can genuinely be delivered twice, including
 * two deliveries racing each other. `recordVerifiedPayment`
 * (`src/lib/public-links/payment.ts`) must credit the invoice exactly once
 * either way: once from a sequential replay (the `existing` fast-path
 * select) and once from a true concurrent race, which is what
 * `payments_paypal_reference_unique_idx` — the partial unique index on
 * `(document_id, reference) WHERE method = 'paypal'` added in migration 0003
 * — actually closes. This spec fails on the pre-fix code (a bare
 * check-then-insert) but passes once the DB-level constraint is in place.
 */
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { db } from "@/db/client";
import { documents, payments } from "@/db/schema";
import { recordVerifiedPayment } from "@/lib/public-links/payment";

import { createClient, createDocument } from "../support/fixtures";

describe("recordVerifiedPayment idempotency", () => {
  let documentId: string;

  beforeEach(async () => {
    const client = await createClient({ currency: "GBP" });
    const document = await createDocument({
      clientId: client.id,
      currency: "GBP",
      totalMinor: 10_000, // £100.00
      issueDate: "2026-01-01",
      status: "unpaid",
    });
    documentId = document.id;
  });

  it("credits a document once for a sequential webhook replay", async () => {
    const input = {
      documentId,
      amountMajor: "100.00",
      currency: "GBP",
      reference: "TXN-SEQUENTIAL-1",
      method: "paypal" as const,
    };

    const first = await recordVerifiedPayment(input);
    const second = await recordVerifiedPayment(input);

    expect(first).toEqual({ ok: true, alreadyRecorded: false });
    expect(second).toEqual({ ok: true, alreadyRecorded: true });

    const rows = await db.select().from(payments).where(eq(payments.documentId, documentId));
    expect(rows).toHaveLength(1);

    const [row] = await db.select().from(documents).where(eq(documents.id, documentId));
    expect(row?.status).toBe("paid");
  });

  it("credits a document once even when the same webhook is replayed concurrently", async () => {
    const input = {
      documentId,
      amountMajor: "100.00",
      currency: "GBP",
      reference: "TXN-CONCURRENT-1",
      method: "paypal" as const,
    };

    // Both calls race past the check-then-insert fast path at once. Without
    // `payments_paypal_reference_unique_idx` this used to insert twice.
    const [first, second] = await Promise.all([recordVerifiedPayment(input), recordVerifiedPayment(input)]);

    const alreadyRecordedFlags = [first, second].map((r) => r.ok && r.alreadyRecorded).sort();
    expect(alreadyRecordedFlags).toEqual([false, true]);

    const rows = await db.select().from(payments).where(eq(payments.documentId, documentId));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.reference).toBe("TXN-CONCURRENT-1");

    const [row] = await db.select().from(documents).where(eq(documents.id, documentId));
    expect(row?.status).toBe("paid");
  });

  it("rejects a currency mismatch without touching the ledger", async () => {
    const result = await recordVerifiedPayment({
      documentId,
      amountMajor: "100.00",
      currency: "USD",
      reference: "TXN-CURRENCY-MISMATCH",
      method: "paypal",
    });

    expect(result).toEqual({ ok: false, reason: "Currency mismatch." });
    const rows = await db.select().from(payments).where(eq(payments.documentId, documentId));
    expect(rows).toHaveLength(0);
  });
});
