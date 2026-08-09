import "server-only";

/**
 * Read side of the product catalogue.
 *
 * Every export here opens with a guard from `src/lib/auth/rbac.ts`, per that
 * module's rule that authorisation belongs at the data-access layer and not on
 * the button. Reads require only an authenticated, active user: the catalogue is
 * a price list, an accountant reconciling invoices has a legitimate reason to
 * look at it, and `manage_products` is what gates *changing* it (see
 * `./actions.ts`). The one exception is `getProductsForPicker`, which is a
 * document-authoring tool and says so explicitly.
 */

import { and, asc, count, desc, eq, inArray, sql, type SQL } from "drizzle-orm";

import { db } from "@/db/client";
import { products, settings } from "@/db/schema";
import { AuthorizationError, can, requireUser } from "@/lib/auth/rbac";
import { money, toMajorString } from "@/lib/money/money";

import {
  productListCondition,
  productSearchCondition,
  productStatusCondition,
} from "./filters";
import { formatRatePercent } from "./pricing";
import { DEFAULT_STATUS_FILTER, PRODUCTS_PAGE_SIZE, type ProductStatusFilter } from "./schema";
import { buildLineDescription, isUuid } from "./text";
import type {
  CatalogueDefaults,
  ProductListPage,
  ProductListRow,
  ProductPickerOption,
  ProductPickerQuery,
  ProductRecord,
} from "./types";

/* -------------------------------------------------------------------------- */
/* Shared row projection                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Columns every catalogue read selects. Explicit rather than `select()` so
 * adding a column to the table cannot silently widen an RSC payload.
 */
const listColumns = {
  id: products.id,
  name: products.name,
  description: products.description,
  sku: products.sku,
  unit: products.defaultUnit,
  priceMinor: products.defaultUnitPrice,
  currency: products.currency,
  taxRatePercent: products.defaultTaxRatePercent,
  isArchived: products.isArchived,
  createdAt: products.createdAt,
  updatedAt: products.updatedAt,
} as const;

type RawRow = {
  id: string;
  name: string;
  description: string | null;
  sku: string | null;
  unit: string;
  priceMinor: number;
  currency: string;
  taxRatePercent: string;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
};

function toListRow(row: RawRow): ProductListRow {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    sku: row.sku,
    unit: row.unit,
    unitPrice: money(row.priceMinor, row.currency),
    taxRatePercent: formatRatePercent(row.taxRatePercent),
    isActive: !row.isArchived,
    updatedAt: row.updatedAt,
  };
}

/* -------------------------------------------------------------------------- */
/* List view                                                                  */
/* -------------------------------------------------------------------------- */

export interface ProductListQuery {
  search?: string;
  status?: ProductStatusFilter;
  /** 1-based. */
  page?: number;
  pageSize?: number;
}

/**
 * One page of the catalogue, plus the counts the list view needs to render its
 * pager and to tell "no products yet" apart from "no products match".
 */
export async function listProducts(query: ProductListQuery = {}): Promise<ProductListPage> {
  const user = await requireUser();

  const status = query.status ?? DEFAULT_STATUS_FILTER;
  const pageSize = Math.min(Math.max(query.pageSize ?? PRODUCTS_PAGE_SIZE, 1), 200);
  const where = productListCondition(user.businessId, query.search, status);

  const [{ value: total }] = await db
    .select({ value: count() })
    .from(products)
    .where(where);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(query.page ?? 1, 1), pageCount);

  const rows = await db
    .select(listColumns)
    .from(products)
    .where(where)
    .orderBy(asc(products.name), asc(products.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  // Cheap enough to always ask: the empty state has to say something different
  // when the catalogue is genuinely empty than when a filter hid everything.
  const [{ value: totalUnfiltered }] = await db
    .select({ value: count() })
    .from(products)
    .where(eq(products.businessId, user.businessId));

  return {
    rows: rows.map(toListRow),
    total,
    totalUnfiltered,
    page,
    pageSize,
    pageCount,
  };
}

/** A single catalogue entry, or null when the id does not exist. */
export async function getProductById(id: string): Promise<ProductRecord | null> {
  const user = await requireUser();

  if (!isUuid(id)) return null;

  const [row] = await db
    .select(listColumns)
    .from(products)
    .where(and(eq(products.id, id), eq(products.businessId, user.businessId)))
    .limit(1);
  if (!row) return null;

  return { ...toListRow(row), createdAt: row.createdAt };
}

/* -------------------------------------------------------------------------- */
/* The invoice line-item picker                                               */
/* -------------------------------------------------------------------------- */

/** Actions that imply a legitimate need to browse the catalogue for a document. */
const PICKER_ACTIONS = ["create_document", "edit_document", "manage_products"] as const;

const PICKER_DEFAULT_LIMIT = 20;
const PICKER_MAX_LIMIT = 100;

/**
 * Searchable catalogue lookup for the invoice line-item editor.
 *
 * See `ProductPickerOption` in `./types.ts` for the full contract and a worked
 * example — in short, each option carries the price twice (as `Money` for
 * display and as a major-unit string for `document_line_items.unit_price`) and a
 * ready-made `lineDescription`, so no call site repeats the conversions.
 *
 * Ordering is deliberate: entries priced in the document's currency come first
 * (an option the editor can use without a conversion is more useful than one it
 * cannot), then alphabetically by name. Deactivated entries are excluded unless
 * asked for — which is the entire point of the active flag — except that `ids`
 * always resolves, so re-opening an old invoice can still name the product a
 * line was built from after that product was retired.
 *
 * Guarded by "can you author a document, or manage the catalogue" rather than a
 * single permission, because both routes lead here legitimately and an
 * accountant's read-only session has no business populating line items.
 */
export async function getProductsForPicker(
  query: ProductPickerQuery = {},
): Promise<ProductPickerOption[]> {
  const user = await requireUser();

  if (!PICKER_ACTIONS.some((action) => can(user, action))) {
    throw new AuthorizationError("Your account cannot add catalogue items to a document.");
  }

  const ids = query.ids?.filter(isUuid) ?? [];
  const resolvingIds = ids.length > 0;

  // An explicit id list is a resolution request, not a search: it ignores both
  // the search term and the active filter, so a line saved against a product
  // that has since been retired still resolves to its name. Either branch is
  // still scoped to the caller's business — a saved line can never resolve a
  // product id belonging to someone else's catalogue.
  const where = resolvingIds
    ? and(inArray(products.id, ids), eq(products.businessId, user.businessId))
    : and(
        eq(products.businessId, user.businessId),
        productSearchCondition(query.search),
        productStatusCondition(query.includeInactive ? "all" : "active"),
      );

  const limit = resolvingIds
    ? Math.min(ids.length, PICKER_MAX_LIMIT)
    : Math.min(Math.max(query.limit ?? PICKER_DEFAULT_LIMIT, 1), PICKER_MAX_LIMIT);

  const currency = normaliseCurrency(query.currency);

  // Sort matching-currency entries to the top without a second round trip. The
  // rank is only added when there is a currency to rank by — a bare `ORDER BY 0`
  // is an ordinal reference in Postgres, not a constant, and would error.
  const orderBy: SQL[] = [];
  if (currency) {
    orderBy.push(sql`case when ${products.currency} = ${currency} then 0 else 1 end`);
  }
  orderBy.push(asc(products.name), asc(products.id));

  const rows = await db
    .select(listColumns)
    .from(products)
    .where(where)
    .orderBy(...orderBy)
    .limit(limit);

  return rows.map((row) => toPickerOption(row, currency));
}

function toPickerOption(row: RawRow, wantedCurrency: string | null): ProductPickerOption {
  const unitPrice = money(row.priceMinor, row.currency);

  return {
    id: row.id,
    name: row.name,
    sku: row.sku,
    description: row.description,
    lineDescription: buildLineDescription(row.name, row.description),
    unit: row.unit,
    unitPrice,
    unitPriceMajor: toMajorString(unitPrice),
    currency: row.currency,
    taxRatePercent: formatRatePercent(row.taxRatePercent),
    currencyMismatch: wantedCurrency !== null && wantedCurrency !== row.currency,
  };
}

/* -------------------------------------------------------------------------- */
/* Account defaults                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Currency and tax rate a brand-new catalogue entry should start from, read from
 * the caller's business's `settings` row (one row per business, keyed by
 * `business_id`). Falls back to the column defaults when the settings row has
 * not been created yet (a fresh install, before the setup wizard runs), so the
 * form is never blocked on configuration.
 */
export async function getCatalogueDefaults(): Promise<CatalogueDefaults> {
  const user = await requireUser();

  const [row] = await db
    .select({
      currency: settings.defaultCurrency,
      taxRatePercent: settings.defaultTaxRatePercent,
      taxRates: settings.taxRates,
    })
    .from(settings)
    .where(eq(settings.businessId, user.businessId))
    .limit(1);

  const currency = normaliseCurrency(row?.currency) ?? "GBP";

  return {
    currency,
    taxRatePercent: formatRatePercent(row?.taxRatePercent ?? "20"),
    taxRateOptions: (row?.taxRates ?? []).map((option) => ({
      label: option.label,
      percent: formatRatePercent(option.percent),
    })),
  };
}

/**
 * Every currency the catalogue actually uses, so the form's currency picker can
 * offer them even when they are outside the common list.
 */
export async function listCatalogueCurrencies(): Promise<string[]> {
  const user = await requireUser();

  const rows = await db
    .selectDistinct({ currency: products.currency })
    .from(products)
    .where(eq(products.businessId, user.businessId))
    .orderBy(asc(products.currency));

  return rows.map((row) => row.currency).filter((value): value is string => Boolean(value));
}

/** Most recently touched entries — for a future dashboard tile and for tests. */
export async function listRecentProducts(limit = 5): Promise<ProductListRow[]> {
  const user = await requireUser();

  const rows = await db
    .select(listColumns)
    .from(products)
    .where(and(eq(products.isArchived, false), eq(products.businessId, user.businessId)))
    .orderBy(desc(products.updatedAt))
    .limit(Math.min(Math.max(limit, 1), 50));

  return rows.map(toListRow);
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function normaliseCurrency(value: string | null | undefined): string | null {
  const code = (value ?? "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : null;
}
