import Link from "next/link";

import { Badge, Button, SearchInput, TextLink, cn } from "@/components/ui";
import {
  PRODUCT_STATUS_FILTERS,
  type ProductStatusFilter,
} from "@/lib/products/schema";

/**
 * The catalogue's filter strip.
 *
 * Deliberately a plain `<form method="get">` and three links: search is a URL,
 * which means it survives a reload, can be bookmarked, and works with
 * JavaScript disabled. The status filters are links rather than a `<select>` for
 * the same reason — a select would need a script to submit on change.
 *
 * Radius grammar holds: the search field is the {rounded.pill}
 * {component.search-input}, and the status filters are pill chips, which is the
 * other thing the pill is for.
 */

const STATUS_LABELS: Record<ProductStatusFilter, string> = {
  active: "Active",
  inactive: "Inactive",
  all: "All",
};

export interface ProductsFiltersProps {
  search: string;
  status: ProductStatusFilter;
}

function statusHref(status: ProductStatusFilter, search: string): string {
  const params = new URLSearchParams();
  if (search) params.set("q", search);
  // `active` is the default, so it stays out of the URL.
  if (status !== "active") params.set("status", status);
  const query = params.toString();
  return query ? `/products?${query}` : "/products";
}

export function ProductsFilters({ search, status }: ProductsFiltersProps) {
  const filtered = search !== "" || status !== "active";

  return (
    <div className="mb-md flex flex-col gap-sm border-b border-hairline pb-md md:flex-row md:items-center md:justify-between">
      <form method="get" className="flex items-center gap-sm">
        {/* Preserved across a search so the chip selection is not lost. */}
        {status !== "active" ? <input type="hidden" name="status" value={status} /> : null}

        <SearchInput
          name="q"
          defaultValue={search}
          placeholder="Search name, code or description"
          aria-label="Search the catalogue"
          containerClassName="w-full md:w-[320px]"
        />
        <Button type="submit" variant="secondary" size="compact">
          Search
        </Button>
      </form>

      <div className="flex items-center gap-sm">
        <nav aria-label="Filter by status" className="flex items-center gap-xs">
          {PRODUCT_STATUS_FILTERS.map((option) => {
            const active = option === status;
            return (
              <Link
                key={option}
                href={statusHref(option, search)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "rounded-pill transition-transform duration-150 ease-out active:scale-95",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus",
                )}
              >
                <Badge tone={active ? "accent" : "neutral"}>{STATUS_LABELS[option]}</Badge>
              </Link>
            );
          })}
        </nav>

        {filtered ? <TextLink href="/products">Clear</TextLink> : null}
      </div>
    </div>
  );
}
