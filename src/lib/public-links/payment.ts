import "server-only";

/**
 * Records a payment that a provider has already verified (today: a PayPal IPN
 * confirmed "VERIFIED" and "Completed" — see `./paypal.ts` and the
 * `paypal-ipn` route). Same ledger, same derivation as a staff member
 * recording one by hand in `src/lib/documents/actions.ts#recordPaymentAction`
 * — this does not reimplement money or status, it inserts the same row and
 * runs the same "paid once the ledger reaches the total" rule. The only thing
 * that differs is *who* is trusted to say the money arrived: a signed-in user
 * there, a provider's own verification here.
 */

import { and, eq, sql } from "drizzle-orm";

import { db } from "@/db/client";
import { documents, payments } from "@/db/schema";
import { record as recordAudit } from "@/lib/audit/log";
import { todayIso } from "@/lib/documents/types";
import { add, compare, fromMajor, money, zero } from "@/lib/money/money";

export interface RecordVerifiedPaymentInput {
  documentId: string;
  /** Major units, as reported by the provider — never a float. */
  amountMajor: string;
  currency: string;
  /** The provider's own transaction id — the idempotency key below. */
  reference: string;
  method: "paypal";
}

export type RecordVerifiedPaymentResult =
  | { ok: true; alreadyRecorded: boolean }
  | { ok: false; reason: string };

export async function recordVerifiedPayment(
  input: RecordVerifiedPaymentInput,
): Promise<RecordVerifiedPaymentResult> {
  const result = await db.transaction(async (tx) => {
    const [document] = await tx
      .select()
      .from(documents)
      .where(eq(documents.id, input.documentId))
      .limit(1);
    if (!document) return { ok: false as const, reason: "Unknown document." };
    if (document.currency !== input.currency) {
      return { ok: false as const, reason: "Currency mismatch." };
    }

    // Idempotency: a provider retries a webhook until it gets a 200. The
    // real guarantee is `payments_paypal_reference_unique_idx` — a partial
    // unique index on (document_id, reference) WHERE method = 'paypal' — so
    // two concurrent deliveries of the same transaction can't both win a
    // check-then-insert race; the database rejects the second insert instead.
    // This upfront check is only a fast path that skips the insert (and the
    // recompute below) for the common sequential-retry case.
    const [existing] = await tx
      .select({ id: payments.id })
      .from(payments)
      .where(and(eq(payments.documentId, document.id), eq(payments.reference, input.reference)))
      .limit(1);
    if (existing) return { ok: true as const, alreadyRecorded: true, businessId: document.businessId };

    const amount = fromMajor(input.amountMajor, document.currency);

    const inserted = await tx
      .insert(payments)
      .values({
        businessId: document.businessId,
        documentId: document.id,
        amount: amount.amount,
        currency: document.currency,
        method: input.method,
        reference: input.reference,
        notes: "Paid online via the public payment link.",
      })
      .onConflictDoNothing({
        target: [payments.documentId, payments.reference],
        where: sql`${payments.method} = 'paypal'`,
      })
      .returning({ id: payments.id });
    if (inserted.length === 0) {
      // Lost the race: another concurrent delivery of the same transaction
      // inserted first. Nothing to credit twice.
      return { ok: true as const, alreadyRecorded: true, businessId: document.businessId };
    }

    const rows = await tx
      .select({ amount: payments.amount, currency: payments.currency })
      .from(payments)
      .where(eq(payments.documentId, document.id));
    const paid = rows.reduce(
      (running, row) => add(running, money(row.amount, row.currency)),
      zero(document.currency),
    );
    const total = money(document.totalAmount, document.currency);
    const settled = compare(paid, total) >= 0;

    await tx
      .update(documents)
      .set({
        status: settled
          ? "paid"
          : document.dueDate && document.dueDate < todayIso()
            ? "overdue"
            : "unpaid",
        paidAt: settled ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(documents.id, document.id));

    return { ok: true as const, alreadyRecorded: false, businessId: document.businessId };
  });

  if (result.ok && !result.alreadyRecorded) {
    await recordAudit({
      businessId: result.businessId,
      entityType: "documents",
      entityId: input.documentId,
      action: "payment_recorded",
      summary: `Payment of ${input.amountMajor} ${input.currency} recorded via PayPal.`,
      after: { amount: input.amountMajor, method: input.method, reference: input.reference },
      userId: null,
    });
  }

  return result.ok ? { ok: true, alreadyRecorded: result.alreadyRecorded } : result;
}
