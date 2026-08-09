/**
 * SQL predicates for the catalogue.
 *
 * Split out of `./queries.ts` — which is `server-only` and opens every export
 * with an auth guard — so the predicates themselves can be exercised against a
 * real database by a script or an integration test without faking a session.
 * Nothing here touches the connection; these are expression builders.
 */

import { and, eq, ilike, or, type SQL } from "drizzle-orm";

import { products } from "@/db/schema";

import { SEARCH_MAX, type ProductStatusFilter } from "./schema";
import { escapeLikePattern, normaliseSearchTerm } from "./text";

/**
 * Case-insensitive substring match across the three fields a person actually
 * searches the catalogue by: the name, the item code, and the description.
 *
 * The term is escaped first — see `escapeLikePattern`, without which a search
 * for "50%" matches every row. `ilike` against a NULL column yields NULL, which
 * `or` treats as "no match", so nullable `sku` and `description` need no
 * special-casing.
 */
export function productSearchCondition(search: string | undefined): SQL | undefined {
  const term = normaliseSearchTerm(search, SEARCH_MAX);
  if (term === "") return undefined;

  const pattern = `%${escapeLikePattern(term)}%`;

  return or(
    ilike(products.name, pattern),
    ilike(products.sku, pattern),
    ilike(products.description, pattern),
  );
}

/** The active-flag filter. `all` deliberately produces no predicate at all. */
export function productStatusCondition(status: ProductStatusFilter): SQL | undefined {
  if (status === "active") return eq(products.isArchived, false);
  if (status === "inactive") return eq(products.isArchived, true);
  return undefined;
}

/** The list view's complete `WHERE`, always scoped to the caller's business. */
export function productListCondition(
  businessId: string,
  search: string | undefined,
  status: ProductStatusFilter,
): SQL | undefined {
  return and(
    eq(products.businessId, businessId),
    productSearchCondition(search),
    productStatusCondition(status),
  );
}
