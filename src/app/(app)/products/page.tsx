import type { Metadata } from "next";

import {
  Badge,
  ButtonLink,
  EmptyState,
  MoneyText,
  PageHeader,
  TBody,
  TCell,
  TFoot,
  TH,
  THead,
  TRow,
  Table,
  TextLink,
} from "@/components/ui";
import { currentUserCan } from "@/lib/auth/rbac";
import { listProducts } from "@/lib/products/queries";
import {
  PRODUCTS_PAGE_SIZE,
  parsePageParam,
  parseStatusFilter,
  SEARCH_MAX,
  type ProductStatusFilter,
} from "@/lib/products/schema";
import { normaliseSearchTerm } from "@/lib/products/text";
import type { ProductListRow } from "@/lib/products/types";

import { ProductActions } from "./product-actions";
import { ProductsFilters } from "./products-filters";

export const metadata: Metadata = {
  title: "Products and services",
  description: "The catalogue of reusable services and products used on documents.",
};

/**
 * §4.7 Services / Products — the catalogue list view.
 *
 * Application dialect of the design system: the type ladder, the hairline rules
 * and the single accent are kept verbatim, but the spacing is a working table's,
 * not a marketing tile's. The whole of the state lives in the URL, so a filtered
 * view is shareable and the back button behaves.
 */
export default async function ProductsPage({ searchParams }: PageProps<"/products">) {
  const params = await searchParams;

  const search = normaliseSearchTerm(params.q, SEARCH_MAX);
  const status = parseStatusFilter(params.status);
  const page = parsePageParam(params.page);

  const [list, canManage] = await Promise.all([
    listProducts({ search, status, page, pageSize: PRODUCTS_PAGE_SIZE }),
    currentUserCan("manage_products"),
  ]);

  const isEmptyCatalogue = list.totalUnfiltered === 0;
  const noMatches = !isEmptyCatalogue && list.total === 0;

  return (
    <>
      <PageHeader
        title="Products and services"
        subtitle="Reusable catalogue entries that populate invoice line items."
        action={
          canManage ? <ButtonLink href="/products/new">New item</ButtonLink> : undefined
        }
      />

      {isEmptyCatalogue ? (
        <EmptyState
          title="No products or services yet"
          description="Add the things you sell once, and every invoice, estimate and recurring bill can pull the name, unit, price and tax rate straight from here."
          action={
            canManage ? (
              <ButtonLink href="/products/new">Add the first item</ButtonLink>
            ) : (
              <p className="text-body text-ink-muted-80">
                Ask the account owner to add catalogue items.
              </p>
            )
          }
        />
      ) : (
        <>
          <ProductsFilters search={search} status={status} />

          {noMatches ? (
            <EmptyState
              title="Nothing matches those filters"
              description={
                search
                  ? `No catalogue item matches “${search}”${
                      status === "all" ? "" : ` among ${statusWord(status)} items`
                    }.`
                  : `There are no ${statusWord(status)} catalogue items.`
              }
              action={<TextLink href="/products">Clear the filters</TextLink>}
            />
          ) : (
            <ProductsTable rows={list.rows} canManage={canManage} />
          )}

          {list.pageCount > 1 ? (
            <Pager
              page={list.page}
              pageCount={list.pageCount}
              search={search}
              status={status}
            />
          ) : null}
        </>
      )}
    </>
  );
}

function statusWord(status: ProductStatusFilter): string {
  return status === "all" ? "catalogue" : status;
}

/* -------------------------------------------------------------------------- */
/* Table                                                                      */
/* -------------------------------------------------------------------------- */

function ProductsTable({
  rows,
  canManage,
}: {
  rows: ProductListRow[];
  canManage: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-hairline">
      <Table>
        <THead>
          <TRow>
            <TH>Name</TH>
            <TH nowrap>Unit</TH>
            <TH numeric nowrap>
              Default price
            </TH>
            <TH numeric nowrap>
              Tax
            </TH>
            <TH nowrap>Status</TH>
            {canManage ? (
              <TH>
                <span className="sr-only">Actions</span>
              </TH>
            ) : null}
          </TRow>
        </THead>

        <TBody>
          {rows.map((row) => (
            <TRow key={row.id}>
              <TCell rowHeader className="min-w-[220px]">
                {canManage ? (
                  <TextLink href={`/products/${row.id}`}>{row.name}</TextLink>
                ) : (
                  row.name
                )}
                {row.sku || row.description ? (
                  <span className="mt-xxs block text-caption text-ink-muted-48">
                    {[row.sku, row.description].filter(Boolean).join(" · ")}
                  </span>
                ) : null}
              </TCell>

              {/* The muted tone goes on a span, not the cell: `cn` does not
                  de-duplicate conflicting utilities, so a second text colour on
                  TCell would leave stylesheet order to decide the winner. */}
              <TCell nowrap>
                <span className="text-ink-muted-80">{row.unit}</span>
              </TCell>

              <TCell numeric nowrap>
                <MoneyText value={row.unitPrice} />
              </TCell>

              <TCell numeric nowrap>
                <span className="text-ink-muted-80">{row.taxRatePercent}%</span>
              </TCell>

              <TCell nowrap>
                <Badge tone={row.isActive ? "strong" : "quiet"}>
                  {row.isActive ? "Active" : "Inactive"}
                </Badge>
              </TCell>

              {canManage ? (
                <TCell>
                  <ProductActions
                    productId={row.id}
                    name={row.name}
                    isActive={row.isActive}
                  />
                </TCell>
              ) : null}
            </TRow>
          ))}
        </TBody>

        <TFoot>
          <TRow>
            <TCell colSpan={canManage ? 6 : 5}>
              <span className="text-caption text-ink-muted-80">
                {rows.length} {rows.length === 1 ? "item" : "items"} shown
              </span>
            </TCell>
          </TRow>
        </TFoot>
      </Table>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Pager                                                                      */
/* -------------------------------------------------------------------------- */

function pageHref(page: number, search: string, status: ProductStatusFilter): string {
  const params = new URLSearchParams();
  if (search) params.set("q", search);
  if (status !== "active") params.set("status", status);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/products?${query}` : "/products";
}

function Pager({
  page,
  pageCount,
  search,
  status,
}: {
  page: number;
  pageCount: number;
  search: string;
  status: ProductStatusFilter;
}) {
  return (
    <nav
      aria-label="Catalogue pages"
      className="mt-md flex items-center justify-between gap-md"
    >
      {page > 1 ? (
        <TextLink href={pageHref(page - 1, search, status)} prefetch={false}>
          ← Previous
        </TextLink>
      ) : (
        <span className="text-body text-ink-muted-48">← Previous</span>
      )}

      <span className="text-caption text-ink-muted-80">
        Page {page} of {pageCount}
      </span>

      {page < pageCount ? (
        <TextLink href={pageHref(page + 1, search, status)} prefetch={false}>
          Next →
        </TextLink>
      ) : (
        <span className="text-body text-ink-muted-48">Next →</span>
      )}
    </nav>
  );
}
