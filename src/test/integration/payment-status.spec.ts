/**
 * Partial payments, the unpaid → paid transition, and that the balance the
 * detail view shows is the same balance the aggregate queries add up to.
 * `recordPaymentAction` derives status from the ledger (§ the module comment
 * in `src/lib/documents/actions.ts`) rather than trusting a caller-asserted
 * value, so this exercises the real transaction: insert the payment row, sum
 * `payments` for the document, compare against `documents.total_amount`.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { recordPaymentAction } from "@/lib/documents/actions";
import { getDocumentDetail } from "@/lib/documents/queries";
import { todayIso } from "@/lib/documents/types";
import { emptyPaymentFormState } from "@/lib/documents/schema";
import { getDashboardSummary, yearPeriod } from "@/lib/reports/queries";
import { db } from "@/db/client";
import { documents } from "@/db/schema";
import { eq } from "drizzle-orm";

import { signInAs } from "../support/auth";
import { createClient, createDocument, createUser } from "../support/fixtures";

function paymentForm(documentId: string, amount: string): FormData {
  const form = new FormData();
  form.set("documentId", documentId);
  form.set("amount", amount);
  form.set("paidAt", todayIso());
  form.set("method", "bank_transfer");
  return form;
}

describe("partial payments and the unpaid -> paid transition", () => {
  let documentId: string;

  beforeEach(async () => {
    const owner = await createUser({ role: "owner" });
    await signInAs(owner.id);

    const client = await createClient({ currency: "GBP", businessId: owner.businessId });
    const document = await createDocument({
      status: "unpaid",
      clientId: client.id,
      totalMinor: 15_000, // £150.00
      issueDate: todayIso(),
      dueDate: "2099-01-01", // never due, so status changes are only ever payment-driven
    });
    documentId = document.id;
  });

  it("a partial payment reduces the balance but does not settle the document", async () => {
    const result = await recordPaymentAction(emptyPaymentFormState, paymentForm(documentId, "60.00"));
    expect(result.status).toBe("success");

    const [row] = await db.select({ status: documents.status }).from(documents).where(eq(documents.id, documentId));
    expect(row?.status).toBe("unpaid");

    const detail = await getDocumentDetail(documentId);
    expect(detail?.paid.amount).toBe(6_000);
    expect(detail?.balance.amount).toBe(9_000);
  });

  it("the payment that reaches the total flips status to paid and stamps paidAt", async () => {
    await recordPaymentAction(emptyPaymentFormState, paymentForm(documentId, "60.00"));
    const final = await recordPaymentAction(emptyPaymentFormState, paymentForm(documentId, "90.00"));
    expect(final.status).toBe("success");

    const [row] = await db
      .select({ status: documents.status, paidAt: documents.paidAt })
      .from(documents)
      .where(eq(documents.id, documentId));
    expect(row?.status).toBe("paid");
    expect(row?.paidAt).not.toBeNull();

    const detail = await getDocumentDetail(documentId);
    expect(detail?.paid.amount).toBe(15_000);
    expect(detail?.balance.amount).toBe(0);
    expect(detail?.payments).toHaveLength(2);
  });

  it("an overpayment still settles the document (balance floors at what it actually is)", async () => {
    const result = await recordPaymentAction(emptyPaymentFormState, paymentForm(documentId, "200.00"));
    expect(result.status).toBe("success");

    const [row] = await db.select({ status: documents.status }).from(documents).where(eq(documents.id, documentId));
    expect(row?.status).toBe("paid");

    const detail = await getDocumentDetail(documentId);
    expect(detail?.balance.amount).toBe(-5_000); // overpaid by £50 — a real credit, not clamped away
  });

  it("the dashboard's outstanding total tracks the same balance after a partial payment", async () => {
    await recordPaymentAction(emptyPaymentFormState, paymentForm(documentId, "60.00"));

    const summary = await getDashboardSummary(yearPeriod(new Date().getUTCFullYear()));
    const gbp = summary.byCurrency.find((row) => row.currency === "GBP");

    expect(gbp?.invoiced.amount).toBe(15_000);
    expect(gbp?.paid.amount).toBe(6_000);
    expect(gbp?.outstanding.amount).toBe(9_000);
  });
});
