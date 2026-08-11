"use server";

/**
 * Document mutations: create, edit, issue, send, take payment, credit, convert,
 * duplicate and delete.
 *
 * Server Actions, not API routes, per the project convention. Each opens with a
 * guard from `src/lib/auth/rbac.ts` before touching a row — the buttons are
 * already hidden from a role that may not use them, and a hand-crafted POST has
 * to fail exactly as hard.
 *
 * Every total written here comes from `calculateDocumentTotals`. Nothing in this
 * file adds, multiplies or rounds money itself; where a balance is needed it is
 * built from `add`/`subtract` on `Money`. That is the §6 requirement about
 * decimal precision, enforced by having no second implementation to drift.
 */

import { randomUUID } from "node:crypto";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db/client";
import {
  attachments,
  brandAssets,
  clients,
  documentLineItems,
  documents,
  payments,
  settings,
  themes,
  type DocumentStatus,
  type StoredTaxBreakdownRow,
} from "@/db/schema";
import { isAuthorizationError, requirePermission, type AuthUser } from "@/lib/auth";
import { record as recordAudit } from "@/lib/audit/log";
import { canIssueInvoice } from "@/lib/billing/plan";
import { logWithReference, withReference } from "@/lib/errors/reference";
import { add, fromMajor, money, subtract, compare, toMajorString, zero } from "@/lib/money/money";

import { saveAttachmentFile, deleteAttachmentFile } from "./attachment-storage";
import { allocateNumber } from "./numbering";
import {
  documentDraftInputSchema,
  documentInputSchema,
  paymentInputSchema,
  totalsFor,
  type AttachmentFormState,
  type DocumentFormState,
  type PaymentFormState,
} from "./schema";
import {
  DOCUMENT_TYPE_META,
  isUuid,
  todayIso,
  type DocumentType,
} from "./types";

const GENERIC_FAILURE = "That could not be saved. Nothing was changed — try again.";

function fieldErrorsFrom(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (!(key in errors)) errors[key] = issue.message;
  }
  return errors;
}

function failure(message: string, fieldErrors?: Record<string, string>): DocumentFormState {
  return { status: "error", message, fieldErrors };
}

/** Text field off a FormData, trimmed. */
function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * The status an issued document should carry. Estimates are "sent" until the
 * client answers; invoices become unpaid, or overdue when the due date has
 * already passed on issue (§4.2's derivation rule, applied at the moment of
 * issue rather than waiting for the next sync).
 */
function issuedStatus(type: DocumentType, dueDate: string | null): DocumentStatus {
  if (!DOCUMENT_TYPE_META[type].billable) return "sent";
  if (dueDate && dueDate < todayIso()) return "overdue";
  return "unpaid";
}

/** The account-default theme, so a new document is branded without asking. */
async function defaultThemeId(businessId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: settings.defaultThemeId })
    .from(settings)
    .where(eq(settings.businessId, businessId))
    .limit(1);
  if (row?.id) return row.id;

  const [fallback] = await db
    .select({ id: themes.id })
    .from(themes)
    .where(
      and(eq(themes.businessId, businessId), eq(themes.isDefault, true), eq(themes.scope, "account")),
    )
    .limit(1);
  return fallback?.id ?? null;
}

/** The account-default logo, so a new document is branded without asking. */
async function defaultBrandAssetId(businessId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: settings.defaultBrandAssetId })
    .from(settings)
    .where(eq(settings.businessId, businessId))
    .limit(1);
  if (row?.id) return row.id;

  const [fallback] = await db
    .select({ id: brandAssets.id })
    .from(brandAssets)
    .where(and(eq(brandAssets.businessId, businessId), eq(brandAssets.isDefault, true)))
    .limit(1);
  return fallback?.id ?? null;
}

/* -------------------------------------------------------------------------- */
/* Create and edit                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Saves the editor.
 *
 * `intent` decides what happens after the write: `draft` leaves the document
 * editable and unnumbered, `issue` allocates a number from the atomic sequence
 * and moves the status on. Numbering happens inside the same transaction as the
 * write, so a failed insert hands the number back instead of burning it.
 */
export async function saveDocumentAction(
  _previousState: DocumentFormState,
  formData: FormData,
): Promise<DocumentFormState> {
  const id = text(formData, "id");
  const intent = text(formData, "intent") === "issue" ? "issue" : "draft";

  let user: AuthUser;
  try {
    user = await requirePermission(id === "" ? "create_document" : "edit_document");
  } catch (error) {
    if (isAuthorizationError(error)) return failure(error.message);
    throw error;
  }

  if (id !== "" && !isUuid(id)) return failure("That document could not be found.");

  let payload: unknown;
  try {
    payload = JSON.parse(text(formData, "payload") || "{}");
  } catch {
    return failure("The editor sent something this server could not read.");
  }

  // Issuing needs every line complete; a draft is "changed freely" per the
  // editor's own copy, so it validates against the looser schema — see
  // documentDraftInputSchema's doc comment.
  const schema = intent === "issue" ? documentInputSchema : documentDraftInputSchema;
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    return failure("Check the highlighted fields and try again.", fieldErrorsFrom(parsed.error));
  }

  const input = parsed.data;

  if (intent === "issue" && !input.clientId) {
    return failure("Choose a client before issuing this document.", {
      clientId: "Choose a client.",
    });
  }

  // The client id arrives in the browser payload, so it must be proven to
  // belong to this business before it is stored — otherwise a caller can point
  // a document at another tenant's client and have that client's name, address
  // and tax number rendered onto the document (the render path resolves the
  // client off the stored id). A foreign or unknown id is refused here, at the
  // one write everything funnels through, rather than silently persisted.
  if (input.clientId) {
    const [owned] = await db
      .select({ id: clients.id })
      .from(clients)
      .where(and(eq(clients.id, input.clientId), eq(clients.businessId, user.businessId)))
      .limit(1);
    if (!owned) {
      return failure("Choose a client from your own list.", {
        clientId: "That client could not be found.",
      });
    }
  }

  // Free-tier cap: only invoices, only when issuing, only enforced once there
  // is a way to upgrade. `canIssueInvoice` is a no-op on every other type and
  // on every deployment without Stripe configured.
  if (intent === "issue" && input.documentType === "invoice") {
    const gate = await canIssueInvoice(user.businessId);
    // `upgrade: true` so the editor can offer a plans link beside the refusal
    // rather than a dead-end message. `failure()` only carries fieldErrors, so
    // build the state directly for this one case.
    if (!gate.allowed) {
      return { status: "error", message: gate.reason ?? "This invoice cannot be issued.", upgrade: true };
    }
  }

  let totals;
  try {
    totals = totalsFor(input);
  } catch (error) {
    console.error("Document totals could not be computed", error);
    return failure("Those figures could not be totalled. Check the quantities and prices.");
  }

  const taxBreakdown: StoredTaxBreakdownRow[] = totals.taxBreakdown.map((row) => ({
    ratePercent: row.ratePercent,
    netAmount: row.net.amount,
    taxAmount: row.tax.amount,
  }));

  const themeId = input.themeId || (await defaultThemeId(user.businessId));
  const brandAssetId = input.brandAssetId || (await defaultBrandAssetId(user.businessId));
  const dueDate = input.dueDate || null;

  /*
   * The transaction *returns* the ids rather than writing to captured `let`s:
   * TypeScript cannot see an assignment made inside a callback, so a captured
   * binding stays narrowed to its initial type at every later use.
   */
  let saved: { documentId: string; issuedNumber: string | null };

  try {
    saved = await db.transaction(async (tx) => {
      let documentId = id;
      let issuedNumber: string | null = null;
      const base = {
        documentType: input.documentType,
        clientId: input.clientId ?? null,
        issueDate: input.issueDate,
        deliveryDate: input.deliveryDate || null,
        dueDate,
        currency: input.currency,
        subtotalAmount: totals.subtotal.amount,
        discountTotalAmount: totals.discountTotal.amount,
        netTotalAmount: totals.netTotal.amount,
        taxTotalAmount: totals.taxTotal.amount,
        totalAmount: totals.total.amount,
        depositAmount: totals.deposit?.amount ?? 0,
        depositPercent: input.depositPercent || null,
        taxBreakdown,
        notes: input.notes || null,
        footerText: input.footerText || null,
        paymentInstructions: input.paymentInstructions || null,
        reference: input.reference || null,
        themeId: themeId ?? null,
        brandAssetId: brandAssetId ?? null,
        layoutTemplateKey: input.layoutTemplateKey || null,
        updatedAt: new Date(),
      };

      if (documentId === "") {
        const [created] = await tx
          .insert(documents)
          .values({ ...base, businessId: user.businessId, status: "draft", createdByUserId: user.id })
          .returning({ id: documents.id });
        if (!created) throw new Error("The document row was not created.");
        documentId = created.id;
      } else {
        const [existing] = await tx
          .select({ status: documents.status })
          .from(documents)
          .where(and(eq(documents.id, documentId), eq(documents.businessId, user.businessId)))
          .limit(1);
        // A cross-tenant id must read exactly like one that was never there.
        if (!existing) throw new DocumentNotFound();
        // An issued document is a record someone has already been shown. Its
        // figures are frozen; only a draft is edited in place.
        if (existing.status !== "draft") throw new DocumentNotEditable();

        await tx
          .update(documents)
          .set(base)
          .where(and(eq(documents.id, documentId), eq(documents.businessId, user.businessId)));
        await tx.delete(documentLineItems).where(eq(documentLineItems.documentId, documentId));
      }

      await tx.insert(documentLineItems).values(
        input.lines.map((line, index) => {
          const computed = totals.lines[index]!;
          return {
            documentId,
            productId: line.productId || null,
            description: line.description,
            quantity: line.quantity,
            unit: line.unit || null,
            unitPrice: line.unitPrice,
            discountPercent: line.discountPercent || "0",
            taxRatePercent: line.taxRatePercent || "0",
            currency: input.currency,
            lineSubtotalAmount: computed.gross.amount,
            lineDiscountAmount: computed.discount.amount,
            lineNetAmount: computed.net.amount,
            lineTaxAmount: computed.tax.amount,
            // Derived through the money engine, never `net + tax` by hand.
            lineTotalAmount: add(computed.net, computed.tax).amount,
            sortOrder: index,
          };
        }),
      );

      if (intent === "issue") {
        const allocated = await allocateNumber(input.documentType, user.businessId, tx);
        issuedNumber = allocated.number;
        await tx
          .update(documents)
          .set({
            number: allocated.number,
            sequenceValue: allocated.sequenceValue,
            sequencePeriodKey: allocated.periodKey,
            status: issuedStatus(input.documentType, dueDate),
            sentAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(documents.id, documentId));
      }

      return { documentId, issuedNumber };
    });
  } catch (error) {
    if (error instanceof DocumentNotFound) return failure("That document could not be found.");
    if (error instanceof DocumentNotEditable) {
      return failure("This document has already been issued, so its figures are fixed.");
    }
    // The one failure a user is most likely to report and we were least able
    // to investigate: the message was identical for every cause, and nothing
    // tied it to the stack trace. The reference is the join key.
    const reference = logWithReference("Document save failed", error);
    return failure(withReference(GENERIC_FAILURE, reference));
  }

  await recordAudit({
    entityType: "documents",
    entityId: saved.documentId,
    action: id === "" ? "created" : "updated",
    summary:
      intent === "issue"
        ? `${DOCUMENT_TYPE_META[input.documentType].label} ${saved.issuedNumber ?? ""} issued.`
        : `${DOCUMENT_TYPE_META[input.documentType].label} saved as a draft.`,
    after: {
      total: toMajorString(totals.total),
      currency: input.currency,
      lines: input.lines.length,
    },
  });

  redirect(`/documents/${saved.documentId}`);
}

class DocumentNotFound extends Error {}
class DocumentNotEditable extends Error {}

/**
 * The free-tier monthly invoice cap stopped this issue. Carries a user-safe
 * message. Not exported — a `"use server"` module may only export async
 * functions, and nothing outside this file needs the type; callers surface
 * `error.message`.
 */
class InvoiceQuotaReached extends Error {}

/* -------------------------------------------------------------------------- */
/* Status transitions                                                         */
/* -------------------------------------------------------------------------- */

/** Issue a draft: allocate its number and move it out of `draft`. */
export async function issueDocumentAction(documentId: string): Promise<void> {
  const user = await requirePermission("send_document");
  if (!isUuid(documentId)) throw new Error("Unknown document.");

  const number = await db.transaction(async (tx) => {
    const [document] = await tx
      .select()
      .from(documents)
      .where(and(eq(documents.id, documentId), eq(documents.businessId, user.businessId)))
      .limit(1);
    if (!document) throw new Error("Unknown document.");
    if (document.status !== "draft") return document.number;
    if (!document.clientId) throw new Error("Choose a client before issuing this document.");

    // Same free-tier cap as the create-and-issue path. A draft that already
    // carries a number (an aborted earlier issue) is being finished, not
    // issued afresh, so it never re-counts against the month.
    if (document.documentType === "invoice" && !document.number) {
      const gate = await canIssueInvoice(user.businessId);
      if (!gate.allowed) throw new InvoiceQuotaReached(gate.reason ?? "Free plan limit reached.");
    }

    // A draft that was numbered once (an aborted issue) keeps its number rather
    // than burning a second one and leaving a gap in the sequence.
    const allocated = document.number
      ? {
          number: document.number,
          sequenceValue: document.sequenceValue,
          periodKey: document.sequencePeriodKey,
        }
      : await allocateNumber(document.documentType, user.businessId, tx);

    await tx
      .update(documents)
      .set({
        number: allocated.number,
        sequenceValue: allocated.sequenceValue,
        sequencePeriodKey: allocated.periodKey,
        status: issuedStatus(document.documentType, document.dueDate),
        sentAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(documents.id, documentId));

    return allocated.number;
  });

  await recordAudit({
    entityType: "documents",
    entityId: documentId,
    action: "status_changed",
    summary: number ? `Issued as ${number}.` : "Issued.",
  });

  refresh();
}

/**
 * Mark a document paid in full: records the balancing payment as well as
 * flipping the status, so the payment ledger and the status never disagree.
 */
export async function markPaidAction(documentId: string): Promise<void> {
  const user = await requirePermission("manage_payments");
  if (!isUuid(documentId)) throw new Error("Unknown document.");

  await db.transaction(async (tx) => {
    const [document] = await tx
      .select()
      .from(documents)
      .where(and(eq(documents.id, documentId), eq(documents.businessId, user.businessId)))
      .limit(1);
    if (!document) throw new Error("Unknown document.");

    const total = money(document.totalAmount, document.currency);
    const existing = await tx
      .select({ amount: payments.amount, currency: payments.currency })
      .from(payments)
      .where(eq(payments.documentId, documentId));

    const paid = existing.reduce(
      (running, row) => add(running, money(row.amount, row.currency)),
      zero(document.currency),
    );
    const balance = subtract(total, paid);

    if (compare(balance, zero(document.currency)) > 0) {
      await tx.insert(payments).values({
        businessId: user.businessId,
        documentId,
        amount: balance.amount,
        currency: document.currency,
        paidAt: new Date(),
        method: "bank_transfer",
        notes: "Marked as paid in full.",
        recordedByUserId: user.id,
      });
    }

    await tx
      .update(documents)
      .set({ status: "paid", paidAt: new Date(), updatedAt: new Date() })
      .where(eq(documents.id, documentId));
  });

  await recordAudit({
    entityType: "documents",
    entityId: documentId,
    action: "status_changed",
    summary: "Marked as paid in full.",
  });

  refresh();
}

/** Cancel an issued document. The number is kept — a gap would break §8. */
export async function cancelDocumentAction(documentId: string): Promise<void> {
  const user = await requirePermission("edit_document");
  if (!isUuid(documentId)) throw new Error("Unknown document.");

  const [updated] = await db
    .update(documents)
    .set({ status: "cancelled", cancelledAt: new Date(), updatedAt: new Date() })
    .where(and(eq(documents.id, documentId), eq(documents.businessId, user.businessId)))
    .returning({ id: documents.id });
  if (!updated) throw new Error("Unknown document.");

  await recordAudit({
    entityType: "documents",
    entityId: documentId,
    action: "status_changed",
    summary: "Cancelled.",
  });

  refresh();
}

/** Record the client's answer to an estimate. */
export async function setEstimateOutcomeAction(
  documentId: string,
  outcome: "accepted" | "declined",
): Promise<void> {
  const user = await requirePermission("edit_document");
  if (!isUuid(documentId)) throw new Error("Unknown document.");

  const [updated] = await db
    .update(documents)
    .set({ status: outcome, updatedAt: new Date() })
    .where(and(eq(documents.id, documentId), eq(documents.businessId, user.businessId)))
    .returning({ id: documents.id });
  if (!updated) throw new Error("Unknown document.");

  await recordAudit({
    entityType: "documents",
    entityId: documentId,
    action: "status_changed",
    summary: outcome === "accepted" ? "Estimate accepted." : "Estimate declined.",
  });

  refresh();
}

/* -------------------------------------------------------------------------- */
/* Payments                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Record a payment against a document and re-derive the status from the ledger.
 *
 * The status is a *function* of what has been received, never something the
 * caller asserts: paid when the balance reaches zero, overdue when money is
 * still owed past the due date, unpaid otherwise.
 */
export async function recordPaymentAction(
  _previousState: PaymentFormState,
  formData: FormData,
): Promise<PaymentFormState> {
  let user: AuthUser;
  try {
    user = await requirePermission("manage_payments");
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const parsed = paymentInputSchema.safeParse({
    documentId: text(formData, "documentId"),
    amount: text(formData, "amount"),
    paidAt: text(formData, "paidAt"),
    method: text(formData, "method"),
    reference: text(formData, "reference"),
    notes: text(formData, "notes"),
  });

  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    return { status: "error", message: issue?.message ?? "Check the payment details." };
  }

  const input = parsed.data;

  try {
    await db.transaction(async (tx) => {
      const [document] = await tx
        .select()
        .from(documents)
        .where(and(eq(documents.id, input.documentId), eq(documents.businessId, user.businessId)))
        .limit(1);
      if (!document) throw new DocumentNotFound();

      // Major units in, minor units stored — the conversion happens once, in
      // `fromMajor`, which is the only place decimals become integers.
      const amount = fromMajor(input.amount, document.currency);

      await tx.insert(payments).values({
        businessId: user.businessId,
        documentId: document.id,
        amount: amount.amount,
        currency: document.currency,
        paidAt: new Date(`${input.paidAt}T12:00:00Z`),
        method: input.method as never,
        reference: input.reference || null,
        notes: input.notes || null,
        recordedByUserId: user.id,
      });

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
    });
  } catch (error) {
    if (error instanceof DocumentNotFound) {
      return { status: "error", message: "That document could not be found." };
    }
    console.error("Payment could not be recorded", error);
    return { status: "error", message: "That payment could not be recorded." };
  }

  await recordAudit({
    entityType: "documents",
    entityId: input.documentId,
    action: "payment_recorded",
    summary: `Payment of ${input.amount} recorded.`,
    after: { amount: input.amount, method: input.method, paidAt: input.paidAt },
  });

  refresh();
  return { status: "success", message: "Payment recorded." };
}

/** Remove a payment and re-derive the document's status from what is left. */
export async function deletePaymentAction(paymentId: string): Promise<void> {
  const user = await requirePermission("manage_payments");
  if (!isUuid(paymentId)) throw new Error("Unknown payment.");

  const documentId = await db.transaction(async (tx) => {
    const [payment] = await tx
      .select({ documentId: payments.documentId })
      .from(payments)
      .where(and(eq(payments.id, paymentId), eq(payments.businessId, user.businessId)))
      .limit(1);
    if (!payment) return null;

    await tx
      .delete(payments)
      .where(and(eq(payments.id, paymentId), eq(payments.businessId, user.businessId)));

    const [document] = await tx
      .select()
      .from(documents)
      .where(eq(documents.id, payment.documentId))
      .limit(1);
    if (!document) return payment.documentId;

    const rows = await tx
      .select({ amount: payments.amount, currency: payments.currency })
      .from(payments)
      .where(eq(payments.documentId, document.id));

    const paid = rows.reduce(
      (running, row) => add(running, money(row.amount, row.currency)),
      zero(document.currency),
    );
    const settled = compare(paid, money(document.totalAmount, document.currency)) >= 0;

    if (document.status !== "draft" && document.status !== "cancelled") {
      await tx
        .update(documents)
        .set({
          status: settled
            ? "paid"
            : document.dueDate && document.dueDate < todayIso()
              ? "overdue"
              : "unpaid",
          paidAt: settled ? document.paidAt : null,
          updatedAt: new Date(),
        })
        .where(eq(documents.id, document.id));
    }

    return payment.documentId;
  });

  await recordAudit({
    entityType: "documents",
    entityId: documentId,
    action: "payment_deleted",
    summary: "Payment removed.",
  });

  refresh();
}

/* -------------------------------------------------------------------------- */
/* Duplicate, convert, delete                                                 */
/* -------------------------------------------------------------------------- */

/** Copy a document into a fresh draft, lines and all. */
export async function duplicateDocumentAction(documentId: string): Promise<void> {
  const user = await requirePermission("create_document");
  if (!isUuid(documentId)) throw new Error("Unknown document.");

  const newId = await copyDocument(documentId, {
    userId: user.id,
    businessId: user.businessId,
    documentType: null,
    linkAsConversion: false,
  });

  await recordAudit({
    entityType: "documents",
    entityId: newId,
    action: "created",
    summary: "Duplicated from an existing document.",
  });

  redirect(`/documents/${newId}/edit`);
}

/**
 * Convert an estimate into an invoice (§4.4). The new document is a draft, so
 * it can be adjusted before it is issued, and it keeps a pointer back to what
 * it came from.
 */
export async function convertDocumentAction(
  documentId: string,
  targetType: DocumentType,
): Promise<void> {
  const user = await requirePermission("create_document");
  if (!isUuid(documentId)) throw new Error("Unknown document.");

  const newId = await copyDocument(documentId, {
    userId: user.id,
    businessId: user.businessId,
    documentType: targetType,
    linkAsConversion: true,
  });

  await recordAudit({
    entityType: "documents",
    entityId: newId,
    action: "converted",
    summary: `Converted to a ${DOCUMENT_TYPE_META[targetType].label.toLowerCase()}.`,
  });

  redirect(`/documents/${newId}/edit`);
}

async function copyDocument(
  sourceId: string,
  options: {
    userId: string;
    businessId: string;
    documentType: DocumentType | null;
    linkAsConversion: boolean;
  },
): Promise<string> {
  return db.transaction(async (tx) => {
    const [source] = await tx
      .select()
      .from(documents)
      .where(and(eq(documents.id, sourceId), eq(documents.businessId, options.businessId)))
      .limit(1);
    if (!source) throw new Error("Unknown document.");

    const lines = await tx
      .select()
      .from(documentLineItems)
      .where(eq(documentLineItems.documentId, sourceId))
      .orderBy(documentLineItems.sortOrder);

    const issueDate = todayIso();

    const [created] = await tx
      .insert(documents)
      .values({
        businessId: options.businessId,
        documentType: options.documentType ?? source.documentType,
        clientId: source.clientId,
        status: "draft",
        issueDate,
        deliveryDate: null,
        dueDate: source.dueDate,
        currency: source.currency,
        subtotalAmount: source.subtotalAmount,
        discountTotalAmount: source.discountTotalAmount,
        netTotalAmount: source.netTotalAmount,
        taxTotalAmount: source.taxTotalAmount,
        totalAmount: source.totalAmount,
        depositAmount: source.depositAmount,
        depositPercent: source.depositPercent,
        taxBreakdown: source.taxBreakdown,
        notes: source.notes,
        footerText: source.footerText,
        paymentInstructions: source.paymentInstructions,
        reference: source.reference,
        themeId: source.themeId,
        brandAssetId: source.brandAssetId,
        layoutTemplateKey: source.layoutTemplateKey,
        convertedFromDocumentId: options.linkAsConversion ? source.id : null,
        createdByUserId: options.userId,
      })
      .returning({ id: documents.id });

    if (!created) throw new Error("The copy could not be created.");

    if (lines.length > 0) {
      await tx.insert(documentLineItems).values(
        lines.map((line, index) => ({
          documentId: created.id,
          productId: line.productId,
          description: line.description,
          quantity: line.quantity,
          unit: line.unit,
          unitPrice: line.unitPrice,
          discountPercent: line.discountPercent,
          taxRatePercent: line.taxRatePercent,
          currency: line.currency,
          lineSubtotalAmount: line.lineSubtotalAmount,
          lineDiscountAmount: line.lineDiscountAmount,
          lineNetAmount: line.lineNetAmount,
          lineTaxAmount: line.lineTaxAmount,
          lineTotalAmount: line.lineTotalAmount,
          sortOrder: index,
        })),
      );
    }

    return created.id;
  });
}

/**
 * Delete a document.
 *
 * Only a draft may be deleted. An issued document is a legal record and its
 * number is part of a gapless sequence (§8) — cancelling keeps both, deleting
 * destroys both, so this refuses rather than offering the choice.
 */
export async function deleteDocumentAction(documentId: string): Promise<void> {
  const user = await requirePermission("delete_document");
  if (!isUuid(documentId)) throw new Error("Unknown document.");

  const [document] = await db
    .select({ status: documents.status, number: documents.number })
    .from(documents)
    .where(and(eq(documents.id, documentId), eq(documents.businessId, user.businessId)))
    .limit(1);

  if (!document) redirect("/documents");

  if (document.status !== "draft") {
    throw new Error(
      "Issued documents cannot be deleted — cancel it instead, so the number stays in sequence.",
    );
  }

  await db
    .delete(documents)
    .where(and(eq(documents.id, documentId), eq(documents.businessId, user.businessId)));

  await recordAudit({
    entityType: "documents",
    entityId: documentId,
    action: "deleted",
    summary: "Draft deleted.",
  });

  redirect("/documents");
}

/* -------------------------------------------------------------------------- */
/* Attachments                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Attach an image to a document (§4.2: "image attachments (JPG, PNG)").
 *
 * Ordering note, same as `@/lib/expenses/actions`' receipt handling: the file
 * is validated and written to disk *before* the row is inserted, so a failed
 * insert never leaves a database row pointing at a file that was never
 * written. A write that succeeds but whose insert then fails is cleaned up
 * below, rather than left as an orphan file.
 */
export async function uploadDocumentAttachmentAction(
  _previousState: AttachmentFormState,
  formData: FormData,
): Promise<AttachmentFormState> {
  let user: AuthUser;
  try {
    user = await requirePermission("edit_document");
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const documentId = text(formData, "documentId");
  if (!isUuid(documentId)) return { status: "error", message: "That document could not be found." };

  const [document] = await db
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.id, documentId), eq(documents.businessId, user.businessId)))
    .limit(1);
  if (!document) return { status: "error", message: "That document could not be found." };

  const upload = formData.get("attachment");
  if (!(upload instanceof File) || upload.size === 0) {
    return { status: "error", message: "Choose a file to attach." };
  }

  const attachmentId = randomUUID();
  const stored = await saveAttachmentFile({ file: upload, attachmentId, documentId });
  if (!stored.ok) return { status: "error", message: stored.message };

  try {
    await db.insert(attachments).values({
      id: stored.attachment.attachmentId,
      businessId: user.businessId,
      documentId,
      kind: "image",
      storagePath: stored.attachment.storagePath,
      originalFilename: stored.attachment.originalFilename,
      mimeType: stored.attachment.mimeType,
      byteSize: stored.attachment.byteSize,
      checksum: stored.attachment.checksum,
      uploadedByUserId: user.id,
    });
  } catch (error) {
    await deleteAttachmentFile(stored.attachment.storagePath);
    console.error("Document attachment could not be saved", error);
    return { status: "error", message: "That attachment could not be saved." };
  }

  await recordAudit({
    entityType: "documents",
    entityId: documentId,
    action: "updated",
    summary: `Attached ${stored.attachment.originalFilename}.`,
  });

  refresh();
  return { status: "success", message: "Attachment added." };
}

/** Removes a single attachment from a document. */
export async function deleteDocumentAttachmentAction(
  _previousState: AttachmentFormState,
  formData: FormData,
): Promise<AttachmentFormState> {
  let user: AuthUser;
  try {
    user = await requirePermission("edit_document");
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const attachmentId = text(formData, "attachmentId");
  if (!isUuid(attachmentId)) {
    return { status: "error", message: "That attachment could not be found." };
  }

  let removed: { storagePath: string } | undefined;
  try {
    [removed] = await db
      .delete(attachments)
      // `isNotNull(documentId)` scopes the delete to document attachments, so
      // this action can never be used to remove an expense receipt.
      .where(
        and(
          eq(attachments.id, attachmentId),
          isNotNull(attachments.documentId),
          eq(attachments.businessId, user.businessId),
        ),
      )
      .returning({ storagePath: attachments.storagePath });

    if (!removed) {
      return { status: "error", message: "That attachment has already been removed." };
    }

    await deleteAttachmentFile(removed.storagePath);
  } catch (error) {
    console.error("Failed to delete document attachment", error);
    return { status: "error", message: "The attachment could not be removed. Try again." };
  }

  refresh();
  return { status: "success", message: "Attachment removed." };
}

/**
 * Bring every stored `overdue` flag back in line with the calendar.
 * Exposed as an action so the dashboard's "refresh" control is a real write and
 * not a page reload pretending to be one.
 */
export async function syncOverdueAction(): Promise<void> {
  const user = await requirePermission("view_document");

  await db
    .update(documents)
    .set({ status: "overdue", updatedAt: new Date() })
    .where(
      and(
        eq(documents.businessId, user.businessId),
        eq(documents.documentType, "invoice"),
        sql`${documents.status} in ('sent','unpaid')`,
        sql`${documents.dueDate} is not null and ${documents.dueDate} < ${todayIso()}`,
      ),
    );

  refresh();
}
