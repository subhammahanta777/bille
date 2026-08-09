"use server";

/**
 * Write side of the product catalogue.
 *
 * Mutations are Server Actions, not API routes, per the project convention, and
 * every one of them opens with `requirePermission("manage_products")` before it
 * touches a row — the guard is the control, and hiding the button is only a
 * courtesy (see the preamble in `src/lib/auth/rbac.ts`).
 *
 * A denied caller gets a message rather than an exception, because all three
 * actions are driven from a form and the form has somewhere to show it. Only
 * `AuthorizationError` is converted; anything else — notably Next's `redirect`
 * signal, which is thrown — is re-raised untouched.
 *
 * Note that a `"use server"` module may only export async functions, which is
 * why the schema, the form-state type and the parsers live in sibling modules.
 */

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";

import { db } from "@/db/client";
import { products } from "@/db/schema";
import { isAuthorizationError, requirePermission, type AuthUser } from "@/lib/auth/rbac";

import {
  PRODUCT_FORM_FIELDS,
  productInputSchema,
  readProductFormValues,
  type ProductFormField,
  type ProductFormState,
  type ProductFormValues,
} from "./schema";
import { isUuid } from "./text";

/** Result of the two non-form actions, shaped so the caller can show a message. */
export interface ProductActionResult {
  ok: boolean;
  message?: string;
}

/* -------------------------------------------------------------------------- */
/* Guard                                                                      */
/* -------------------------------------------------------------------------- */

type Guard = { ok: true; user: AuthUser } | { ok: false; message: string };

/**
 * `requirePermission` redirects a signed-out caller (by throwing Next's redirect
 * signal) and throws `AuthorizationError` for a signed-in one who simply is not
 * allowed. Only the second is turned into form state; swallowing the first would
 * render a blank page instead of the login screen.
 */
async function guardManageProducts(): Promise<Guard> {
  try {
    const user = await requirePermission("manage_products");
    return { ok: true, user };
  } catch (error) {
    if (isAuthorizationError(error)) return { ok: false, message: error.message };
    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/* Create / update                                                            */
/* -------------------------------------------------------------------------- */

function errorState(
  values: ProductFormValues,
  message: string,
  fieldErrors?: Partial<Record<ProductFormField, string>>,
): ProductFormState {
  return { status: "error", message, values, fieldErrors };
}

/**
 * Creates or updates one catalogue entry.
 *
 * One action for both because the form is identical and the only difference is
 * the presence of a hidden `id` — two near-identical actions would be two places
 * to forget the guard.
 *
 * `useActionState`-shaped: returns state on failure, redirects on success.
 */
export async function saveProductAction(
  _prevState: ProductFormState,
  formData: FormData,
): Promise<ProductFormState> {
  const values = readProductFormValues(formData);

  const guard = await guardManageProducts();
  if (!guard.ok) return errorState(values, guard.message);

  const rawId = formData.get("id");
  const id = typeof rawId === "string" && rawId !== "" ? rawId : null;

  if (id !== null && !isUuid(id)) {
    return errorState(values, "That catalogue item no longer exists.");
  }

  const parsed = productInputSchema.safeParse(values);

  if (!parsed.success) {
    return errorState(
      values,
      "Check the highlighted fields and try again.",
      collectFieldErrors(parsed.error.issues),
    );
  }

  const input = parsed.data;

  const row = {
    name: input.name,
    description: input.description,
    sku: input.sku,
    defaultUnit: input.defaultUnit,
    defaultUnitPrice: input.defaultUnitPriceMinor,
    currency: input.currency,
    defaultTaxRatePercent: input.defaultTaxRatePercent,
    isArchived: !input.isActive,
  };

  try {
    if (id === null) {
      await db.insert(products).values({ ...row, businessId: guard.user.businessId });
    } else {
      const updated = await db
        .update(products)
        .set({ ...row, updatedAt: new Date() })
        .where(and(eq(products.id, id), eq(products.businessId, guard.user.businessId)))
        .returning({ id: products.id });

      if (updated.length === 0) {
        return errorState(values, "That catalogue item no longer exists.");
      }
    }
  } catch (error) {
    // Only the item-code constraint is translated. A 23505 from a constraint
    // added later would be a bug, and mislabelling it as a duplicate code would
    // hide that bug behind a plausible-looking form error.
    if (uniqueViolation(error)?.includes("sku")) {
      return errorState(values, "Check the highlighted fields and try again.", {
        sku: "Another catalogue item already uses that code.",
      });
    }
    throw error;
  }

  redirect("/products");
}

/* -------------------------------------------------------------------------- */
/* Delete                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Permanently removes a catalogue entry.
 *
 * Safe to do even against a product that has been invoiced: every reference to
 * it (`document_line_items.product_id`, `recurring_invoice_line_items.product_id`)
 * is declared `on delete set null`, and the line itself carries its own frozen
 * description, unit and price. Deleting the catalogue entry therefore drops the
 * reporting link and changes no issued document — which is the behaviour §4.7
 * asks for when it says users should be able to "remove catalog items".
 *
 * Deactivating instead (see `setProductActiveAction`) is the right move when the
 * link is worth keeping; the list view offers both.
 */
export async function deleteProductAction(id: string): Promise<ProductActionResult> {
  const guard = await guardManageProducts();
  if (!guard.ok) return guard;

  if (typeof id !== "string" || !isUuid(id)) {
    return { ok: false, message: "That catalogue item no longer exists." };
  }

  const removed = await db
    .delete(products)
    .where(and(eq(products.id, id), eq(products.businessId, guard.user.businessId)))
    .returning({ id: products.id });

  // Deleting is idempotent: a double submit is not an error worth showing.
  if (removed.length > 0) refresh();

  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Activate / deactivate                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Flips the active flag (`products.is_archived`, inverted — see ./schema.ts).
 *
 * A deactivated entry keeps every document line that already references it and
 * simply stops being offered by `getProductsForPicker`.
 */
export async function setProductActiveAction(
  id: string,
  isActive: boolean,
): Promise<ProductActionResult> {
  const guard = await guardManageProducts();
  if (!guard.ok) return guard;

  if (typeof id !== "string" || !isUuid(id)) {
    return { ok: false, message: "That catalogue item no longer exists." };
  }

  const updated = await db
    .update(products)
    .set({ isArchived: !isActive, updatedAt: new Date() })
    .where(and(eq(products.id, id), eq(products.businessId, guard.user.businessId)))
    .returning({ id: products.id });

  if (updated.length === 0) {
    return { ok: false, message: "That catalogue item no longer exists." };
  }

  refresh();
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Maps zod issues onto the form's fields, keeping the first message per field.
 *
 * Typed structurally rather than against `ZodIssue` so this does not have to
 * track zod's internal issue union, and filtered against `PRODUCT_FORM_FIELDS`
 * so a path the form has no input for (the schema's transform output, say)
 * cannot produce an error the user can never clear.
 */
function collectFieldErrors(
  issues: readonly { path: PropertyKey[]; message: string }[],
): Partial<Record<ProductFormField, string>> {
  const collected: Partial<Record<ProductFormField, string>> = {};

  for (const issue of issues) {
    const [head] = issue.path;
    if (typeof head !== "string") continue;
    if (!PRODUCT_FORM_FIELDS.includes(head as ProductFormField)) continue;

    const field = head as ProductFormField;
    collected[field] ??= issue.message;
  }

  return collected;
}

/**
 * Returns the violated constraint's name for a Postgres unique violation
 * (SQLSTATE 23505), or null for anything else. The only unique constraint on
 * `products` is `products_sku_unique`, so a 23505 here can only be a duplicate
 * item code — but the name is read rather than assumed, so a constraint added
 * later cannot be silently mislabelled as one.
 */
function uniqueViolation(error: unknown): string | null {
  // Drizzle wraps driver errors in a `DrizzleQueryError` and hangs the original
  // postgres.js error off `cause`, so the chain has to be walked rather than the
  // top-level object inspected.
  let current: unknown = error;

  for (let depth = 0; depth < 5 && typeof current === "object" && current !== null; depth += 1) {
    const candidate = current as { code?: unknown; constraint_name?: unknown; cause?: unknown };

    if (candidate.code === "23505") {
      return typeof candidate.constraint_name === "string" ? candidate.constraint_name : "";
    }

    current = candidate.cause;
  }

  return null;
}
