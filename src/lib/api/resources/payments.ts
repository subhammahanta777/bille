import "server-only";

/**
 * Payment recording for the public API. Mirrors `recordPaymentAction` in
 * `src/lib/documents/actions.ts` — same status-derivation rule (paid once the
 * ledger balance reaches zero, overdue past the due date, unpaid otherwise) —
 * rewritten without the cookie session and the Server Action plumbing. See the
 * module note in `./clients.ts`.
 */

import { and, eq } from "drizzle-orm";

import { db } from "@/db/client";
import { documents, payments, type Payment } from "@/db/schema";
import { record as recordAudit } from "@/lib/audit/log";
import { paymentInputSchema, type PaymentInput } from "@/lib/documents/schema";
import { isUuid, todayIso } from "@/lib/documents/types";
import { add, fromMajor, money, zero, compare } from "@/lib/money/money";

export type PaymentValidationError = { ok: false; issues: Record<string, string> };

function fieldErrors(error: import("zod").ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "(root)";
    if (!(key in errors)) errors[key] = issue.message;
  }
  return errors;
}

export function parsePaymentInput(
  payload: unknown,
): { ok: true; data: PaymentInput } | PaymentValidationError {
  const parsed = paymentInputSchema.safeParse(payload);
  if (!parsed.success) return { ok: false, issues: fieldErrors(parsed.error) };
  return { ok: true, data: parsed.data };
}

export async function listPaymentsApi(documentId: string, businessId: string): Promise<Payment[]> {
  if (!isUuid(documentId)) return [];
  // Filtering on `payments.businessId` (not a join through `documents`) is
  // enough on its own since payments are always stamped with the business
  // that recorded them, and cheaper than a join.
  return db
    .select()
    .from(payments)
    .where(and(eq(payments.documentId, documentId), eq(payments.businessId, businessId)))
    .orderBy(payments.paidAt);
}

export class PaymentRecordError extends Error {}

export async function recordPaymentApi(
  input: PaymentInput,
  actor: { userId: string | null },
  businessId: string,
): Promise<Payment> {
  const created = await db.transaction(async (tx) => {
    const [document] = await tx
      .select()
      .from(documents)
      .where(and(eq(documents.id, input.documentId), eq(documents.businessId, businessId)))
      .limit(1);
    if (!document) throw new PaymentRecordError("That document could not be found.");

    const amount = fromMajor(input.amount, document.currency);

    const [row] = await tx
      .insert(payments)
      .values({
        businessId,
        documentId: document.id,
        amount: amount.amount,
        currency: document.currency,
        paidAt: new Date(`${input.paidAt}T12:00:00Z`),
        method: input.method,
        reference: input.reference || null,
        notes: input.notes || null,
        recordedByUserId: actor.userId,
      })
      .returning();
    if (!row) throw new PaymentRecordError("The payment could not be recorded.");

    const rows = await tx
      .select({ amount: payments.amount, currency: payments.currency })
      .from(payments)
      .where(eq(payments.documentId, document.id));

    const paid = rows.reduce(
      (running, r) => add(running, money(r.amount, r.currency)),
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

    return row;
  });

  await recordAudit({
    entityType: "documents",
    entityId: input.documentId,
    action: "payment_recorded",
    summary: `Payment of ${input.amount} recorded via the API.`,
    after: { amount: input.amount, method: input.method, paidAt: input.paidAt },
    userId: actor.userId,
  });

  return created;
}
