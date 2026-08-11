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
import { currentUserCan } from "@/lib/auth";
import { expenseAmountsFromRow } from "@/lib/expenses/amounts";
import { UNCATEGORISED_LABEL } from "@/lib/expenses/constants";
import {
  expenseFiltersToQuery,
  hasActiveFilters,
  parseExpenseFilters,
} from "@/lib/expenses/filters";
import { describePeriod, formatIsoDate } from "@/lib/expenses/periods";
import {
  countAllExpenses,
  getExpenseTotalsForFilters,
  listExpenseCategories,
  listExpenses,
} from "@/lib/expenses/queries";
import { isMultiCurrency } from "@/lib/expenses/totals";

import { ExpenseFilterBar } from "./expense-filters";

export const metadata: Metadata = {
  title: "Expenses",
  description: "Recorded costs, filtered by period and category.",
};

/**
 * `/expenses` — the expense ledger.
 *
 * Data-dense dialect of the design system: the type ladder, the hairlines and
 * the single accent are kept; the marketing spacing is not. Every figure comes
 * from the database through `src/lib/expenses/queries`, and every amount is
 * rendered by `MoneyText` from a `Money`, never from a hand-formatted number.
 */
export default async function ExpensesPage({ searchParams }: PageProps<"/expenses">) {
  const filters = parseExpenseFilters(await searchParams);

  const [canManage, page, totals, categories, ledgerSize] = await Promise.all([
    currentUserCan("manage_expenses"),
    listExpenses(filters),
    getExpenseTotalsForFilters(filters),
    listExpenseCategories(),
    countAllExpenses(),
  ]);

  const multiCurrency = isMultiCurrency(totals);
  const firstRowNumber = page.total === 0 ? 0 : (page.page - 1) * page.pageSize + 1;
  const lastRowNumber = Math.min(page.page * page.pageSize, page.total);

  return (
    <>
      <PageHeader
        title="Expenses"
        subtitle={describePeriod(filters.period)}
        action={
          canManage ? <ButtonLink href="/expenses/new">Record expense</ButtonLink> : null
        }
      />

      <ExpenseFilterBar
        filters={filters}
        categories={categories.categories}
        uncategorisedCount={categories.uncategorisedCount}
      />

      <div className="mt-lg">
        {page.total === 0 ? (
          ledgerSize === 0 ? (
            <EmptyState
              title="No expenses recorded yet"
              description="Record what the business spends and it lands here, ready to net off against revenue in reporting."
              action={
                canManage ? (
                  <ButtonLink href="/expenses/new">Record the first expense</ButtonLink>
                ) : null
              }
            />
          ) : (
            <EmptyState
              title="Nothing matches these filters"
              description={`No expenses fall inside ${describePeriod(filters.period).toLowerCase()}${
                filters.category ? ` in ${filters.category}` : ""
              }. Widen the period or clear the filters to see the rest of the ledger.`}
              action={hasActiveFilters(filters) ? <TextLink href="/expenses">Clear filters</TextLink> : null}
            />
          )
        ) : (
          <div className="rounded-lg border border-hairline">
            <Table
              containerClassName="rounded-lg"
              caption={
                <span className="px-sm">
                  {page.total === 1 ? "1 expense" : `${page.total} expenses`} ·{" "}
                  {describePeriod(filters.period)}
                </span>
              }
            >
              <THead>
                <TRow>
                  <TH nowrap>Date</TH>
                  <TH>Vendor</TH>
                  <TH>Category</TH>
                  <TH>Client</TH>
                  <TH>Receipt</TH>
                  <TH numeric>Net</TH>
                  <TH numeric>Tax</TH>
                  <TH numeric>Total</TH>
                </TRow>
              </THead>

              <TBody>
                {page.rows.map((row) => {
                  const amounts = expenseAmountsFromRow(row);
                  return (
                    <TRow key={row.id}>
                      <TCell nowrap>{formatIsoDate(row.expenseDate)}</TCell>

                      <TCell rowHeader>
                        <TextLink href={`/expenses/${row.id}`}>{row.vendor}</TextLink>
                        {row.description ? (
                          <span className="mt-xxs block max-w-[38ch] truncate text-caption text-ink-muted-80">
                            {row.description}
                          </span>
                        ) : null}
                      </TCell>

                      <TCell nowrap>
                        {row.category ?? (
                          <span className="text-ink-muted-48">{UNCATEGORISED_LABEL}</span>
                        )}
                      </TCell>

                      <TCell nowrap>
                        {row.clientName ? (
                          <span className="flex items-center gap-xs">
                            <span className="truncate">{row.clientName}</span>
                            {row.isBillable ? <Badge tone="neutral">Billable</Badge> : null}
                          </span>
                        ) : row.isBillable ? (
                          <Badge tone="neutral">Billable</Badge>
                        ) : (
                          <span className="text-ink-muted-48">—</span>
                        )}
                      </TCell>

                      <TCell nowrap>
                        {row.receiptCount > 0 ? (
                          <Badge tone="strong">
                            {row.receiptCount === 1 ? "1 file" : `${row.receiptCount} files`}
                          </Badge>
                        ) : (
                          <span className="text-ink-muted-48">—</span>
                        )}
                      </TCell>

                      <TCell numeric>
                        <MoneyText value={amounts.net} />
                      </TCell>
                      <TCell numeric>
                        <MoneyText value={amounts.tax} emphasis="muted" />
                      </TCell>
                      <TCell numeric>
                        <MoneyText value={amounts.gross} emphasis="strong" />
                      </TCell>
                    </TRow>
                  );
                })}
              </TBody>

              {/*
                The aggregate row covers every expense matching the filters, not
                only the page on screen — a total that changed as you paged
                would be worse than no total at all. One row per currency: the
                money engine refuses to add GBP to EUR, and so does this.
              */}
              <TFoot>
                {totals.byCurrency.map((currencyTotals) => (
                  <TRow key={currencyTotals.currency}>
                    <TCell colSpan={5} className="text-caption-strong">
                      {multiCurrency
                        ? `Total in ${currencyTotals.currency}`
                        : "Total for this period"}
                      <span className="ml-xs text-caption text-ink-muted-80">
                        {currencyTotals.count === 1
                          ? "1 expense"
                          : `${currencyTotals.count} expenses`}
                      </span>
                    </TCell>
                    <TCell numeric>
                      <MoneyText value={currencyTotals.net} emphasis="strong" />
                    </TCell>
                    <TCell numeric>
                      <MoneyText value={currencyTotals.tax} emphasis="strong" />
                    </TCell>
                    <TCell numeric>
                      <MoneyText value={currencyTotals.gross} emphasis="strong" />
                    </TCell>
                  </TRow>
                ))}
              </TFoot>
            </Table>
          </div>
        )}
      </div>

      {page.pageCount > 1 ? (
        <nav
          aria-label="Expense pages"
          className="mt-md flex items-center justify-between gap-sm"
        >
          <p className="text-caption text-ink-muted-80">
            Showing {firstRowNumber}–{lastRowNumber} of {page.total}
          </p>
          <div className="flex items-center gap-sm">
            {page.page > 1 ? (
              <ButtonLink
                variant="secondary"
                size="compact"
                href={`/expenses${expenseFiltersToQuery(filters, { page: page.page - 1 })}`}
              >
                Previous
              </ButtonLink>
            ) : null}
            {page.page < page.pageCount ? (
              <ButtonLink
                variant="secondary"
                size="compact"
                href={`/expenses${expenseFiltersToQuery(filters, { page: page.page + 1 })}`}
              >
                Next
              </ButtonLink>
            ) : null}
          </div>
        </nav>
      ) : null}

      {multiCurrency ? (
        <p className="mt-md text-caption text-ink-muted-48">
          This period contains more than one currency. Totals are reported per currency —
          Finvoyce holds no exchange rates and will not add them together.
        </p>
      ) : null}
    </>
  );
}
