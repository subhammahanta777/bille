"use server";

/**
 * Recurring invoice generation (§4.3 — "The system should generate and
 * optionally auto-send invoices at each interval").
 *
 * `generateDueInvoices` is the whole of the scheduling behaviour, written so it
 * is callable from three places without changing: the "run now" button on the
 * recurring list, a BullMQ repeatable job, and a cron-driven CLI. It is
 * idempotent per due date — a definition whose `nextRunDate` has already moved
 * past today produces nothing — so running it twice in a minute cannot bill a
 * client twice.
 *
 * Totals come from `calculateDocumentTotals` and numbers from the atomic
 * allocator, exactly as the interactive editor does; a generated invoice is
 * indistinguishable from a typed one.
 */

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { and, asc, eq, inArray, lte } from "drizzle-orm";

import { env } from "@/env";
import { db, type Transaction } from "@/db/client";
import {
  documentLineItems,
  documents,
  clients,
  products,
  recurringInvoiceLineItems,
  recurringInvoices,
  users,
  type StoredTaxBreakdownRow,
} from "@/db/schema";
import { requirePermission, ResourceNotFoundError } from "@/lib/auth";
import { record as recordAudit } from "@/lib/audit/log";
import { documentHref } from "@/lib/clients/format";
import { logWithReference, withReference } from "@/lib/errors/reference";
import { allocateNumber } from "@/lib/documents/numbering";
import { queueEmail } from "@/lib/email/queue";
import { add } from "@/lib/money/money";
import { money, toMajorString } from "@/lib/money/money";
import { calculateDocumentTotals } from "@/lib/money/totals";

import { addDays, advance, hasFinished, isUuid, todayIso } from "./types";

export interface GenerationResult {
  generated: number;
  documentIds: string[];
  message: string;
}

export interface RecurringFormState {
  status: "idle" | "error";
  message?: string;
}

/** Create the minimal useful recurring definition from one catalogue item. */
export async function createRecurringInvoiceAction(
  _previous: RecurringFormState,
  formData: FormData,
): Promise<RecurringFormState> {
  const user = await requirePermission("create_document");
  const name = String(formData.get("name") ?? "").trim();
  const clientId = String(formData.get("clientId") ?? "");
  const productId = String(formData.get("productId") ?? "");
  const interval = String(formData.get("interval") ?? "monthly");
  const startDate = String(formData.get("startDate") ?? "");
  const quantity = String(formData.get("quantity") ?? "1").trim();
  const dueInDays = Number.parseInt(String(formData.get("dueInDays") ?? "14"), 10);
  const intervalCount = Number.parseInt(String(formData.get("intervalCount") ?? "1"), 10);

  if (!name || !isUuid(clientId) || !isUuid(productId) || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    return { status: "error", message: "Complete the name, client, product, and first invoice date." };
  }
  if (!(["weekly", "monthly", "quarterly", "yearly"] as const).includes(interval as never)) {
    return { status: "error", message: "Choose a valid schedule." };
  }
  if (!Number.isInteger(intervalCount) || intervalCount < 1 || intervalCount > 100) {
    return { status: "error", message: "The interval count must be between 1 and 100." };
  }
  if (!Number.isInteger(dueInDays) || dueInDays < 0 || dueInDays > 365) {
    return { status: "error", message: "Payment terms must be between 0 and 365 days." };
  }
  if (!/^\d+(?:\.\d{1,6})?$/.test(quantity) || Number(quantity) <= 0) {
    return { status: "error", message: "Quantity must be greater than zero." };
  }

  const [client, product] = await Promise.all([
    db.select().from(clients).where(and(eq(clients.id, clientId), eq(clients.businessId, user.businessId))).limit(1),
    db.select().from(products).where(and(eq(products.id, productId), eq(products.businessId, user.businessId))).limit(1),
  ]);
  if (!client[0] || !product[0] || product[0].isArchived) {
    return { status: "error", message: "That client or product is no longer available." };
  }
  if (client[0].currency !== product[0].currency) {
    return { status: "error", message: "Choose a product priced in the client's currency." };
  }

  const definitionId = await db.transaction(async (tx) => {
    const [definition] = await tx
      .insert(recurringInvoices)
      .values({
        businessId: user.businessId,
        name,
        clientId,
        interval: interval as "weekly" | "monthly" | "quarterly" | "yearly",
        intervalCount,
        startDate,
        nextRunDate: startDate,
        currency: client[0].currency,
        dueInDays,
        autoSend: formData.get("autoSend") === "on",
        createdByUserId: user.id,
      })
      .returning({ id: recurringInvoices.id });
    if (!definition) throw new Error("Recurring definition was not created.");

    await tx.insert(recurringInvoiceLineItems).values({
      recurringInvoiceId: definition.id,
      productId: product[0].id,
      description: product[0].description
        ? `${product[0].name} — ${product[0].description}`
        : product[0].name,
      quantity,
      unit: product[0].defaultUnit,
      unitPrice: toMajorString(money(product[0].defaultUnitPrice, product[0].currency)),
      discountPercent: "0",
      taxRatePercent: product[0].defaultTaxRatePercent,
      sortOrder: 0,
    });
    return definition.id;
  });

  await recordAudit({
    entityType: "recurring_invoices",
    entityId: definitionId,
    action: "created",
    summary: `Recurring definition ${name} created.`,
  });
  redirect("/recurring");
}

/**
 * Generate an invoice for every active definition whose next run date has
 * arrived, for one business. Returns what it did, so the caller can say so.
 *
 * `userId` is `null` for a system/background caller (the recurring worker
 * tick, which has no session) and the audit trail's `created_by_user_id`
 * / actor come out `null` accordingly — same "explicit override, no session
 * required" pattern `@/lib/audit/log`'s `record()` uses for its own `userId`
 * override, and the same shape `@/lib/reminders/queue.ts`'s
 * `startReminderScheduler()` already uses to call `evaluateReminders(businessId)`
 * once per business with no session dependency at all.
 */
async function generateDueInvoicesForBusiness(
  businessId: string,
  userId: string | null,
): Promise<GenerationResult> {
  const today = todayIso();

  const due = await db
    .select({ id: recurringInvoices.id })
    .from(recurringInvoices)
    .where(
      and(
        eq(recurringInvoices.businessId, businessId),
        eq(recurringInvoices.isActive, true),
        lte(recurringInvoices.nextRunDate, today),
      ),
    )
    .orderBy(asc(recurringInvoices.nextRunDate));

  const documentIds: string[] = [];

  for (const row of due) {
    const created = await db.transaction((tx) => generateOne(tx, row.id, userId, businessId));
    if (created) documentIds.push(created);
  }

  for (const documentId of documentIds) {
    await recordAudit({
      businessId,
      userId,
      entityType: "documents",
      entityId: documentId,
      action: "created",
      summary: "Generated from a recurring definition.",
    });
  }

  // The "run now" paths return their result to a user watching the screen; a
  // background tick (userId === null) drafts into the void, so it is the only
  // path that has to *tell* someone. Do it here, best-effort — the drafts have
  // already committed and a mail failure must never undo them.
  if (userId === null) await notifyOwnerOfDraftInvoices(businessId, documentIds);

  // `refresh()` invalidates the caller's UI cache, and only works inside a
  // request/Server Action. The background worker tick (userId === null) has no
  // request, so calling it there throws "refresh can only be called from
  // within a Server Action" and fails the whole generation. Only the
  // session-scoped "run now" path (a real userId) has a UI to refresh.
  if (userId !== null) refresh();

  return {
    generated: documentIds.length,
    documentIds,
    message:
      documentIds.length === 0
        ? "Nothing is due yet — no invoices were generated."
        : documentIds.length === 1
          ? "One invoice was generated."
          : `${documentIds.length} invoices were generated.`,
  };
}

/**
 * Tell the business owner that the background tick just drafted invoices.
 *
 * Only *drafts* are announced. An `autoSend` definition's invoice is issued and
 * mailed to the client by `scheduler.ts`'s auto-send step, so there is nothing
 * for the owner to review-and-send and telling them to would be wrong — the
 * `status = "draft"` filter keeps this to exactly the "nobody was told" case.
 *
 * Best-effort by construction: the drafts have already committed, so any
 * failure here — no owner row, the mail transport being down — is logged and
 * swallowed rather than allowed to bubble up and fail the generation. That is
 * also what makes it inert-safe: with no SMTP/queue configured, `queueEmail`
 * degrades gracefully on its own and generation still succeeds.
 */
async function notifyOwnerOfDraftInvoices(
  businessId: string,
  documentIds: string[],
): Promise<void> {
  if (documentIds.length === 0) return;

  try {
    // No session in this path, so the recipient is resolved by role the same
    // way the reminder scheduler resolves its (client) recipient by row —
    // there is exactly one owner per business.
    const [owner] = await db
      .select({ email: users.email, name: users.name })
      .from(users)
      .where(
        and(eq(users.businessId, businessId), eq(users.role, "owner"), eq(users.isActive, true)),
      )
      .limit(1);
    if (!owner) return;

    const drafts = await db
      .select({
        id: documents.id,
        number: documents.number,
        scheduleName: recurringInvoices.name,
        clientName: clients.companyName,
      })
      .from(documents)
      .innerJoin(recurringInvoices, eq(recurringInvoices.id, documents.recurringInvoiceId))
      .leftJoin(clients, eq(clients.id, documents.clientId))
      .where(and(inArray(documents.id, documentIds), eq(documents.status, "draft")));

    const appUrl = env.APP_URL.replace(/\/+$/, "");

    for (const draft of drafts) {
      await queueEmail(
        "recurring_generated",
        { address: owner.email, name: owner.name },
        {
          name: owner.name,
          scheduleName: draft.scheduleName,
          documentNumber: draft.number,
          clientName: draft.clientName ?? "your client",
          // Recurring definitions only ever produce invoices, so this is always
          // the `/invoices/[id]` owner route — the owner's authenticated view,
          // never the public `/pay/[token]` link a client-facing mail would use.
          viewUrl: `${appUrl}${documentHref("invoice", draft.id)}`,
        },
        { businessId, entityType: "documents", entityId: draft.id },
      );
    }
  } catch (error) {
    console.error(
      `Recurring generation: could not notify the owner of business ${businessId}; the drafts are unaffected.`,
      error,
    );
  }
}

/**
 * Generate an invoice for every active definition whose next run date has
 * arrived, for the signed-in user's business. The "run now" entry point for
 * the UI — scopes to `requirePermission()`'s session, as every user-facing
 * server action must.
 */
export async function generateDueInvoices(): Promise<GenerationResult> {
  const user = await requirePermission("create_document");
  return generateDueInvoicesForBusiness(user.businessId, user.id);
}

/**
 * Same generation, for a caller with no HTTP session — the BullMQ worker
 * tick. Takes the business id explicitly instead of deriving it from a
 * cookie, because a queue tick has none. Exported for `./scheduler.ts`,
 * which loops every business and calls this once per business.
 */
export async function generateDueInvoicesForBusinessId(businessId: string): Promise<GenerationResult> {
  return generateDueInvoicesForBusiness(businessId, null);
}

/** Generate the next invoice for one definition, whether or not it is due. */
export async function generateRecurringNowAction(
  recurringInvoiceId: string,
): Promise<GenerationResult> {
  // Outside the try on purpose: an authorization failure must keep throwing so
  // the framework can redirect to sign-in. Only the generation itself is caught.
  const user = await requirePermission("create_document");
  if (!isUuid(recurringInvoiceId)) throw new Error("Unknown recurring invoice.");

  /*
   * This whole body used to run uncaught. A throw from `generateOne` — a bad
   * definition, a database error — escaped the action, hit the Server
   * Components error boundary and replaced the *entire page* with "Something
   * went wrong", for a failure that belongs to one row's button. React reported
   * it as the deliberately-opaque error 441, so the operator got a page-level
   * failure with no way to tell what broke.
   *
   * Returning a message instead keeps the failure where the user clicked: the
   * caller already renders `result.message` inline in an `aria-live` region.
   */
  let documentId: string | null;
  try {
    documentId = await db.transaction((tx) =>
      generateOne(tx, recurringInvoiceId, user.id, user.businessId, { force: true }),
    );

    if (documentId) {
      await recordAudit({
        entityType: "documents",
        entityId: documentId,
        action: "created",
        summary: "Generated on demand from a recurring definition.",
      });
    }
  } catch (error) {
    const reference = logWithReference(
      `Recurring generation failed for definition ${recurringInvoiceId}`,
      error,
    );
    return {
      generated: 0,
      documentIds: [],
      message: withReference("That could not be generated. Nothing was saved or sent.", reference),
    };
  }

  refresh();

  return {
    generated: documentId ? 1 : 0,
    documentIds: documentId ? [documentId] : [],
    message: documentId
      ? "Invoice generated as a draft."
      : "This definition has finished its schedule, so nothing was generated.",
  };
}

/** Pause or resume a definition. */
export async function setRecurringActiveAction(
  recurringInvoiceId: string,
  isActive: boolean,
): Promise<void> {
  const user = await requirePermission("edit_document");
  if (!isUuid(recurringInvoiceId)) throw new Error("Unknown recurring invoice.");

  // A cross-tenant id must fail exactly like a nonexistent one: the WHERE
  // clause itself excludes other businesses' rows, so a mismatched id simply
  // updates nothing rather than ever touching another tenant's definition.
  const [updated] = await db
    .update(recurringInvoices)
    .set({ isActive, updatedAt: new Date() })
    .where(
      and(
        eq(recurringInvoices.id, recurringInvoiceId),
        eq(recurringInvoices.businessId, user.businessId),
      ),
    )
    .returning({ id: recurringInvoices.id });

  if (!updated) throw new ResourceNotFoundError();

  await recordAudit({
    entityType: "recurring_invoices",
    entityId: recurringInvoiceId,
    action: "updated",
    summary: isActive ? "Recurring billing resumed." : "Recurring billing paused.",
  });

  refresh();
}

/**
 * The generator itself. Returns the new document id, or null when the
 * definition has run its course.
 *
 * Generated invoices are created as **drafts** unless `autoSend` is set, which
 * is the conservative default: a schedule that silently issues numbered legal
 * documents while nobody is looking is the failure everyone remembers.
 */
async function generateOne(
  tx: Transaction,
  recurringInvoiceId: string,
  userId: string | null,
  businessId: string,
  options: { force?: boolean } = {},
): Promise<string | null> {
  const [definition] = await tx
    .select()
    .from(recurringInvoices)
    // Scoped by business here too (not just by the caller's due-list query):
    // generateRecurringNowAction passes a caller-supplied id straight
    // through, so a cross-tenant id must resolve to nothing rather than
    // another business's definition.
    .where(and(eq(recurringInvoices.id, recurringInvoiceId), eq(recurringInvoices.businessId, businessId)))
    .limit(1);

  if (!definition) return null;
  if (!options.force && !definition.isActive) return null;
  if (hasFinished(definition)) return null;

  const templateLines = await tx
    .select()
    .from(recurringInvoiceLineItems)
    .where(eq(recurringInvoiceLineItems.recurringInvoiceId, recurringInvoiceId))
    .orderBy(asc(recurringInvoiceLineItems.sortOrder));

  if (templateLines.length === 0) return null;

  const totals = calculateDocumentTotals({
    currency: definition.currency,
    lines: templateLines.map((line) => ({
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountPercent: line.discountPercent,
      taxRatePercent: line.taxRatePercent,
    })),
  });

  const issueDate = definition.nextRunDate <= todayIso() ? definition.nextRunDate : todayIso();
  const dueDate = addDays(issueDate, definition.dueInDays);

  const taxBreakdown: StoredTaxBreakdownRow[] = totals.taxBreakdown.map((row) => ({
    ratePercent: row.ratePercent,
    netAmount: row.net.amount,
    taxAmount: row.tax.amount,
  }));

  const allocated = definition.autoSend ? await allocateNumber("invoice", businessId, tx) : null;

  const [created] = await tx
    .insert(documents)
    .values({
      businessId,
      documentType: "invoice",
      clientId: definition.clientId,
      status: definition.autoSend ? "unpaid" : "draft",
      number: allocated?.number ?? null,
      sequenceValue: allocated?.sequenceValue ?? null,
      sequencePeriodKey: allocated?.periodKey ?? null,
      issueDate,
      dueDate,
      currency: definition.currency,
      subtotalAmount: totals.subtotal.amount,
      discountTotalAmount: totals.discountTotal.amount,
      netTotalAmount: totals.netTotal.amount,
      taxTotalAmount: totals.taxTotal.amount,
      totalAmount: totals.total.amount,
      taxBreakdown,
      notes: definition.notes,
      footerText: definition.footerText,
      themeId: definition.themeId,
      brandAssetId: definition.brandAssetId,
      recurringInvoiceId: definition.id,
      createdByUserId: userId,
      sentAt: definition.autoSend ? new Date() : null,
    })
    .returning({ id: documents.id });

  if (!created) throw new Error("The generated invoice could not be created.");

  await tx.insert(documentLineItems).values(
    templateLines.map((line, index) => {
      const computed = totals.lines[index]!;
      return {
        documentId: created.id,
        productId: line.productId,
        description: line.description,
        quantity: line.quantity,
        unit: line.unit,
        unitPrice: line.unitPrice,
        discountPercent: line.discountPercent,
        taxRatePercent: line.taxRatePercent,
        currency: definition.currency,
        lineSubtotalAmount: computed.gross.amount,
        lineDiscountAmount: computed.discount.amount,
        lineNetAmount: computed.net.amount,
        lineTaxAmount: computed.tax.amount,
        lineTotalAmount: add(computed.net, computed.tax).amount,
        sortOrder: index,
      };
    }),
  );

  await tx
    .update(recurringInvoices)
    .set({
      lastRunDate: issueDate,
      nextRunDate: advance(definition.nextRunDate, definition.interval, definition.intervalCount),
      occurrencesGenerated: definition.occurrencesGenerated + 1,
      lastGeneratedDocumentId: created.id,
      updatedAt: new Date(),
    })
    .where(eq(recurringInvoices.id, definition.id));

  return created.id;
}
