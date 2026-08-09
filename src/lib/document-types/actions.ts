"use server";

/**
 * The one mutation this module owns: raising a credit note against an
 * already-issued invoice (§4.4).
 *
 * Everything else about pro forma invoices, purchase orders and delivery
 * notes is the existing `src/lib/documents` editor and actions used generically
 * — they need no code of their own. A credit note is different: it has to
 * start from another document's lines, negate them, and keep a pointer back to
 * what it credits, and nothing in `src/lib/documents/actions.ts` builds a
 * document from another document's lines with the sign flipped. So that one
 * operation lives here, built out of the same pieces `saveDocumentAction` uses
 * — `calculateDocumentTotals`, `allocateNumber`, `record` — rather than a
 * second implementation of any of them.
 *
 * The result is a **draft**, same as `duplicateDocumentAction` and
 * `convertDocumentAction`: it lands on the edit screen so the negated lines can
 * be checked before anything is numbered, and issuing it goes through the
 * existing "Issue" button and the existing atomic sequence.
 */

import { redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";

import { db } from "@/db/client";
import { documentLineItems, documents, type StoredTaxBreakdownRow } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { record as recordAudit } from "@/lib/audit/log";
import { decimal } from "@/lib/money/money";
import { isUuid, todayIso } from "@/lib/documents/types";

import { creditNoteTotals } from "./credit-note";

class SourceInvoiceNotCreditable extends Error {}

/**
 * Create a draft credit note against `sourceInvoiceId`: every line copied over
 * with its unit price negated, so `calculateDocumentTotals` — the one place
 * gross/discount/tax/total are ever computed — produces a mirror image of the
 * invoice's totals rather than a second, hand-rolled negation of each figure.
 * `convertedFromDocumentId` is set to the invoice, which is what lets the
 * client's outstanding balance (summed straight off `documents.total_amount`
 * elsewhere in the app) net the two off against each other with no extra code.
 */
export async function createCreditNoteAction(sourceInvoiceId: string): Promise<void> {
  const user = await requirePermission("create_document");
  if (!isUuid(sourceInvoiceId)) throw new Error("Unknown invoice.");

  const created = await db.transaction(async (tx) => {
    const [source] = await tx
      .select()
      .from(documents)
      .where(and(eq(documents.id, sourceInvoiceId), eq(documents.businessId, user.businessId)))
      .limit(1);

    if (!source) throw new SourceInvoiceNotCreditable("That invoice could not be found.");
    if (source.documentType !== "invoice") {
      throw new SourceInvoiceNotCreditable("Only an invoice can be credited.");
    }
    if (source.status === "draft") {
      throw new SourceInvoiceNotCreditable("Issue the invoice before crediting it.");
    }
    if (!source.clientId) {
      throw new SourceInvoiceNotCreditable("This invoice has no client to credit.");
    }

    const sourceLines = await tx
      .select()
      .from(documentLineItems)
      .where(eq(documentLineItems.documentId, source.id))
      .orderBy(asc(documentLineItems.sortOrder), asc(documentLineItems.createdAt));

    // The sign flip, and the only place it happens: every other figure on the
    // credit note is derived from these negated unit prices by the same money
    // engine that totalled the invoice. See `./credit-note.ts` and its test.
    const totals = creditNoteTotals(source.currency, sourceLines);

    const taxBreakdown: StoredTaxBreakdownRow[] = totals.taxBreakdown.map((row) => ({
      ratePercent: row.ratePercent,
      netAmount: row.net.amount,
      taxAmount: row.tax.amount,
    }));

    const [inserted] = await tx
      .insert(documents)
      .values({
        businessId: user.businessId,
        documentType: "credit_note",
        clientId: source.clientId,
        status: "draft",
        issueDate: todayIso(),
        currency: source.currency,
        subtotalAmount: totals.subtotal.amount,
        discountTotalAmount: totals.discountTotal.amount,
        netTotalAmount: totals.netTotal.amount,
        taxTotalAmount: totals.taxTotal.amount,
        totalAmount: totals.total.amount,
        taxBreakdown,
        footerText: source.footerText,
        reference: source.number ? `Credit for ${source.number}` : "Credit note",
        themeId: source.themeId,
        brandAssetId: source.brandAssetId,
        convertedFromDocumentId: source.id,
        createdByUserId: user.id,
      })
      .returning({ id: documents.id });

    if (!inserted) throw new Error("The credit note could not be created.");

    if (sourceLines.length > 0) {
      await tx.insert(documentLineItems).values(
        sourceLines.map((line, index) => {
          const computed = totals.lines[index]!;
          return {
            documentId: inserted.id,
            productId: line.productId,
            description: line.description,
            quantity: line.quantity,
            unit: line.unit,
            unitPrice: decimal(line.unitPrice).negated().toString(),
            discountPercent: line.discountPercent,
            taxRatePercent: line.taxRatePercent,
            currency: source.currency,
            lineSubtotalAmount: computed.gross.amount,
            lineDiscountAmount: computed.discount.amount,
            lineNetAmount: computed.net.amount,
            lineTaxAmount: computed.tax.amount,
            lineTotalAmount: computed.net.amount + computed.tax.amount,
            sortOrder: index,
          };
        }),
      );
    }

    return { id: inserted.id, sourceNumber: source.number };
  });

  await recordAudit({
    entityType: "documents",
    entityId: created.id,
    action: "converted",
    summary: created.sourceNumber
      ? `Credit note drafted against ${created.sourceNumber}.`
      : "Credit note drafted against an invoice.",
  });

  redirect(`/documents/${created.id}/edit`);
}
