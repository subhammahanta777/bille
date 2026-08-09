"use server";

/**
 * Expense mutations.
 *
 * Server Actions rather than API routes, per the project convention. Each one
 * opens with `requireExpenseManagement()` before it touches data — the buttons
 * are already hidden from an accountant, but a hand-crafted POST has to fail
 * just as hard, and it does so here rather than at the button.
 *
 * Ordering note on receipts: the file is validated and written *before* the
 * expense row is inserted, because a filesystem write cannot join the database
 * transaction. If the insert then fails, the orphaned file is removed. The
 * reverse order would leave a row claiming a receipt that does not exist, which
 * is the worse of the two failures.
 */

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db/client";
import { attachments, clients, expenses } from "@/db/schema";
import { isAuthorizationError, type AuthUser } from "@/lib/auth";

import { requireExpenseManagement } from "./access";
import { resolveExpenseAmounts } from "./amounts";
import {
  emptyExpenseActionState,
  expenseInputSchema,
  expenseValuesFromFormData,
  taxInputFrom,
  type ExpenseActionState,
  type ExpenseFormField,
  type ExpenseFormState,
  type ExpenseFormValues,
} from "./form-schema";
import { deleteReceiptFile, deleteReceiptFiles, saveReceiptFile } from "./storage";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const GENERIC_SAVE_FAILURE =
  "The expense could not be saved. Nothing was changed — try again.";

function textField(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

/** Postgres foreign-key violation, i.e. a client id that no longer resolves. */
function isForeignKeyViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23503";
}

function failure(
  message: string,
  values: ExpenseFormValues,
  fieldErrors?: Partial<Record<ExpenseFormField, string>>,
): ExpenseFormState {
  return { status: "error", message, values, fieldErrors };
}

/* -------------------------------------------------------------------------- */
/* Create and update                                                          */
/* -------------------------------------------------------------------------- */

/**
 * Creates a new expense or updates an existing one, depending on the hidden
 * `id` field. One action for both because the validation, the money resolution
 * and the receipt handling are identical, and a second copy of them would be a
 * second place for the tax rules to drift.
 */
export async function saveExpenseAction(
  _previousState: ExpenseFormState,
  formData: FormData,
): Promise<ExpenseFormState> {
  const values = expenseValuesFromFormData(formData);

  let user: AuthUser;
  try {
    user = await requireExpenseManagement();
  } catch (error) {
    if (isAuthorizationError(error)) return failure(error.message, values);
    throw error;
  }

  const id = textField(formData, "id");
  if (id !== "" && !UUID_PATTERN.test(id)) {
    return failure("That expense could not be found.", values);
  }

  const parsed = expenseInputSchema.safeParse(values);
  if (!parsed.success) {
    const { fieldErrors } = z.flattenError(parsed.error);
    const messages: Partial<Record<ExpenseFormField, string>> = {};
    for (const [field, issues] of Object.entries(fieldErrors)) {
      const first = issues?.[0];
      if (first) messages[field as ExpenseFormField] = first;
    }
    return failure("Check the highlighted fields and try again.", values, messages);
  }

  const input = parsed.data;

  // A clientId from the form could name another business' client; the FK
  // check on insert only proves the row exists somewhere, not that it's ours.
  if (input.clientId) {
    const [owned] = await db
      .select({ id: clients.id })
      .from(clients)
      .where(and(eq(clients.id, input.clientId), eq(clients.businessId, user.businessId)));
    if (!owned) {
      return failure("That client no longer exists. Choose another.", values, {
        clientId: "Choose a client that still exists.",
      });
    }
  }

  let amounts;
  try {
    amounts = resolveExpenseAmounts({
      currency: input.currency,
      amountMajor: input.amount,
      tax: taxInputFrom(input),
    });
  } catch (error) {
    console.error("Expense amounts could not be resolved", error);
    return failure("That amount could not be read. Check the amount and currency.", values);
  }

  const row = {
    vendor: input.vendor,
    description: input.description,
    expenseDate: input.expenseDate,
    category: input.category,
    amount: amounts.net.amount,
    taxAmount: amounts.tax.amount,
    taxRatePercent: amounts.taxRatePercent,
    currency: input.currency,
    paymentMethod: input.paymentMethod,
    reference: input.reference,
    notes: input.notes,
    clientId: input.clientId,
    isBillable: input.isBillable,
  };

  /* The receipt, if one was attached. Written first — see the module note. */
  const upload = formData.get("receipt");
  let stored: Awaited<ReturnType<typeof saveReceiptFile>> | null = null;

  if (upload instanceof File && upload.size > 0) {
    stored = await saveReceiptFile({ file: upload, expenseDate: input.expenseDate });
    if (!stored.ok) {
      return failure("The receipt could not be attached.", values, { receipt: stored.message });
    }
  }

  const receipt = stored?.ok ? stored.receipt : null;

  let expenseId = id;

  try {
    await db.transaction(async (tx) => {
      if (id === "") {
        const [created] = await tx
          .insert(expenses)
          .values({ ...row, businessId: user.businessId, createdByUserId: user.id })
          .returning({ id: expenses.id });
        if (!created) throw new Error("The expense row was not created.");
        expenseId = created.id;
      } else {
        const [updated] = await tx
          .update(expenses)
          .set({ ...row, updatedAt: new Date() })
          .where(and(eq(expenses.id, id), eq(expenses.businessId, user.businessId)))
          .returning({ id: expenses.id });
        if (!updated) throw new ExpenseNotFound();
        expenseId = updated.id;
      }

      if (receipt) {
        await tx.insert(attachments).values({
          id: receipt.attachmentId,
          businessId: user.businessId,
          expenseId,
          kind: "receipt",
          storagePath: receipt.storagePath,
          originalFilename: receipt.originalFilename,
          mimeType: receipt.mimeType,
          byteSize: receipt.byteSize,
          checksum: receipt.checksum,
          uploadedByUserId: user.id,
        });
      }
    });
  } catch (error) {
    if (receipt) await deleteReceiptFile(receipt.storagePath);

    if (error instanceof ExpenseNotFound) {
      return failure("That expense no longer exists.", values);
    }
    if (isForeignKeyViolation(error)) {
      return failure("That client no longer exists. Choose another.", values, {
        clientId: "Choose a client that still exists.",
      });
    }
    console.error("Failed to save expense", error);
    return failure(GENERIC_SAVE_FAILURE, values);
  }

  if (id === "") {
    // New expenses land on their own page, where the receipt list lives.
    redirect(`/expenses/${expenseId}`);
  }

  refresh();
  return { status: "success", message: "Expense saved." };
}

class ExpenseNotFound extends Error {
  constructor() {
    super("Expense not found");
    this.name = "ExpenseNotFound";
  }
}

/* -------------------------------------------------------------------------- */
/* Delete                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Deletes an expense and every receipt hanging off it.
 *
 * The attachment rows go with the expense by `on delete cascade`; the files are
 * removed afterwards, best effort, because a failed unlink must not undo a
 * delete the user asked for.
 */
export async function deleteExpenseAction(
  _previousState: ExpenseActionState,
  formData: FormData,
): Promise<ExpenseActionState> {
  let user: AuthUser;
  try {
    user = await requireExpenseManagement();
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const id = textField(formData, "id");
  if (!UUID_PATTERN.test(id)) {
    return { status: "error", message: "That expense could not be found." };
  }

  let storagePaths: string[] = [];

  try {
    storagePaths = await db.transaction(async (tx) => {
      // Read before delete — the rows go with the expense via `on delete
      // cascade`, so reading them after would find nothing. Scoping the
      // delete (not this select) to the caller's business is what makes a
      // cross-tenant id a no-op: if `deleted` comes back empty, this array is
      // thrown away below and never reaches the filesystem cleanup.
      const files = await tx
        .select({ storagePath: attachments.storagePath })
        .from(attachments)
        .where(eq(attachments.expenseId, id));

      const [deleted] = await tx
        .delete(expenses)
        .where(and(eq(expenses.id, id), eq(expenses.businessId, user.businessId)))
        .returning({ id: expenses.id });

      if (!deleted) throw new ExpenseNotFound();
      return files.map((file) => file.storagePath);
    });
  } catch (error) {
    if (error instanceof ExpenseNotFound) {
      return { status: "error", message: "That expense has already been deleted." };
    }
    console.error("Failed to delete expense", error);
    return { status: "error", message: "The expense could not be deleted. Try again." };
  }

  await deleteReceiptFiles(storagePaths);
  redirect("/expenses");
}

/** Removes a single receipt from an expense. */
export async function deleteReceiptAction(
  _previousState: ExpenseActionState,
  formData: FormData,
): Promise<ExpenseActionState> {
  let user: AuthUser;
  try {
    user = await requireExpenseManagement();
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const attachmentId = textField(formData, "attachmentId");
  if (!UUID_PATTERN.test(attachmentId)) {
    return { status: "error", message: "That receipt could not be found." };
  }

  try {
    const [removed] = await db
      .delete(attachments)
      // `isNotNull(expenseId)` scopes the delete to expense receipts, so this
      // action can never be used to detach a document's image.
      .where(
        and(
          eq(attachments.id, attachmentId),
          isNotNull(attachments.expenseId),
          eq(attachments.businessId, user.businessId),
        ),
      )
      .returning({ storagePath: attachments.storagePath });

    if (!removed) {
      return { status: "error", message: "That receipt has already been removed." };
    }

    await deleteReceiptFile(removed.storagePath);
  } catch (error) {
    console.error("Failed to delete receipt", error);
    return { status: "error", message: "The receipt could not be removed. Try again." };
  }

  refresh();
  return emptyExpenseActionState;
}
