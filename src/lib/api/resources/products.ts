import "server-only";

/**
 * Product/service catalogue access for the public API. Same rationale as
 * `./clients.ts`: a parallel path to `src/lib/products/**`, not a wrapper,
 * because those modules are cookie-session-bound. Validation is reused as-is
 * from `src/lib/products/schema.ts`.
 */

import { and, count, desc, eq, ilike } from "drizzle-orm";

import { db } from "@/db/client";
import { products, type Product } from "@/db/schema";
import { record as recordAudit } from "@/lib/audit/log";
import { productInputSchema, type ProductInput } from "@/lib/products/schema";

import { paginate, type Page, type PageParams } from "../pagination";

export interface ListProductsOptions extends PageParams {
  search?: string;
  active?: boolean;
}

export async function listProductsApi(
  businessId: string,
  options: ListProductsOptions,
): Promise<Page<Product>> {
  const conditions = [
    eq(products.businessId, businessId),
    options.active === undefined ? undefined : eq(products.isArchived, !options.active),
    options.search ? ilike(products.name, `%${options.search}%`) : undefined,
  ].filter((c): c is NonNullable<typeof c> => c !== undefined);

  const where = and(...conditions);

  const [rows, [totalRow]] = await Promise.all([
    db
      .select()
      .from(products)
      .where(where)
      .orderBy(desc(products.createdAt))
      .limit(options.limit)
      .offset(options.offset),
    db.select({ value: count() }).from(products).where(where),
  ]);

  return paginate(rows, options, totalRow?.value ?? 0);
}

export async function getProductApi(id: string, businessId: string): Promise<Product | null> {
  const [row] = await db
    .select()
    .from(products)
    .where(and(eq(products.id, id), eq(products.businessId, businessId)))
    .limit(1);
  return row ?? null;
}

function fieldErrors(error: import("zod").ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "(root)";
    if (!(key in errors)) errors[key] = issue.message;
  }
  return errors;
}

export type ProductValidationError = { ok: false; issues: Record<string, string> };

export function parseProductInput(
  payload: unknown,
): { ok: true; data: ProductInput } | ProductValidationError {
  const parsed = productInputSchema.safeParse(payload);
  if (!parsed.success) return { ok: false, issues: fieldErrors(parsed.error) };
  return { ok: true, data: parsed.data };
}

function columnValues(input: ProductInput) {
  return {
    name: input.name,
    description: input.description,
    sku: input.sku,
    defaultUnit: input.defaultUnit,
    defaultUnitPrice: input.defaultUnitPriceMinor,
    currency: input.currency,
    defaultTaxRatePercent: input.defaultTaxRatePercent,
    isArchived: !input.isActive,
  };
}

export async function createProductApi(
  input: ProductInput,
  actor: { userId: string | null },
  businessId: string,
): Promise<Product> {
  const [created] = await db
    .insert(products)
    .values({ ...columnValues(input), businessId })
    .returning();
  if (!created) throw new Error("The product could not be created.");

  await recordAudit({
    entityType: "products",
    entityId: created.id,
    action: "created",
    summary: `${created.name} created via the API.`,
    userId: actor.userId,
  });

  return created;
}

export async function updateProductApi(
  id: string,
  input: ProductInput,
  actor: { userId: string | null },
  businessId: string,
): Promise<Product | null> {
  const [updated] = await db
    .update(products)
    .set({ ...columnValues(input), updatedAt: new Date() })
    .where(and(eq(products.id, id), eq(products.businessId, businessId)))
    .returning();
  if (!updated) return null;

  await recordAudit({
    entityType: "products",
    entityId: id,
    action: "updated",
    summary: `${updated.name} updated via the API.`,
    userId: actor.userId,
  });

  return updated;
}

export async function archiveProductApi(
  id: string,
  actor: { userId: string | null },
  businessId: string,
): Promise<boolean> {
  const [updated] = await db
    .update(products)
    .set({ isArchived: true, updatedAt: new Date() })
    .where(and(eq(products.id, id), eq(products.businessId, businessId)))
    .returning({ id: products.id, name: products.name });
  if (!updated) return false;

  await recordAudit({
    entityType: "products",
    entityId: id,
    action: "updated",
    summary: `${updated.name} archived via the API.`,
    userId: actor.userId,
  });

  return true;
}
