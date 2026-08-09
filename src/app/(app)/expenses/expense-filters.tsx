import { Button, Input, Select, TextLink } from "@/components/ui";
import { UNCATEGORISED_FILTER_VALUE, UNCATEGORISED_LABEL } from "@/lib/expenses/constants";
import { categorySelectValue, hasActiveFilters, type ExpenseFilters } from "@/lib/expenses/filters";
import { PERIOD_OPTIONS } from "@/lib/expenses/periods";
import type { ExpenseCategoryCount } from "@/lib/expenses/queries";

/**
 * The list-view filter bar.
 *
 * A plain `<form method="get">`: the filters live in the URL, so a filtered
 * view is linkable, survives a refresh, and works with no JavaScript at all.
 * There is no client component here — `Input`, `Select` and `Button` are
 * rendered from the server and hydrate as themselves.
 *
 * `defaultValue` rather than `value` throughout: these controls are
 * uncontrolled, and the URL is the state.
 */
export function ExpenseFilterBar({
  filters,
  categories,
  uncategorisedCount,
}: {
  filters: ExpenseFilters;
  categories: ExpenseCategoryCount[];
  uncategorisedCount: number;
}) {
  const categoryOptions = [
    { value: "", label: "All categories" },
    ...categories.map((row) => ({
      value: row.category,
      label: `${row.category} (${row.count})`,
    })),
    ...(uncategorisedCount > 0
      ? [
          {
            value: UNCATEGORISED_FILTER_VALUE,
            label: `${UNCATEGORISED_LABEL} (${uncategorisedCount})`,
          },
        ]
      : []),
  ];

  return (
    <form
      method="get"
      action="/expenses"
      className="rounded-lg border border-hairline bg-canvas-parchment p-md"
    >
      <div className="grid grid-cols-1 gap-sm sm:grid-cols-2 lg:grid-cols-4">
        <Select
          name="period"
          label="Period"
          defaultValue={filters.periodKey}
          options={PERIOD_OPTIONS.map((option) => ({
            value: option.value,
            label: option.label,
          }))}
        />

        <Select
          name="category"
          label="Category"
          defaultValue={categorySelectValue(filters)}
          options={categoryOptions}
        />

        <Input
          name="from"
          type="date"
          label="From"
          defaultValue={filters.customFrom ?? ""}
          hint="Used with Custom range"
        />

        <Input
          name="to"
          type="date"
          label="To"
          defaultValue={filters.customTo ?? ""}
          hint="Used with Custom range"
        />
      </div>

      <div className="mt-sm flex flex-col gap-sm sm:flex-row sm:items-end sm:justify-between">
        <Input
          name="q"
          type="search"
          label="Search"
          placeholder="Vendor, description or reference"
          defaultValue={filters.query ?? ""}
          containerClassName="sm:max-w-[420px] sm:flex-1"
        />

        <div className="flex items-center gap-sm">
          <Button type="submit" size="compact">
            Apply
          </Button>
          {hasActiveFilters(filters) ? <TextLink href="/expenses">Clear</TextLink> : null}
        </div>
      </div>
    </form>
  );
}
