import type { Metadata } from "next";

import {
  Card,
  CardHeader,
  EmptyState,
  MoneyText,
  PageHeader,
  TBody,
  TCell,
  TH,
  THead,
  TRow,
  Table,
  TextLink,
} from "@/components/ui";
import { PeriodPicker } from "@/components/reports/period-picker";
import { RevenueBars } from "@/components/reports/revenue-bars";
import { StatTile } from "@/components/reports/stat-tile";
import { requirePermission } from "@/lib/auth";
import {
  getMonthlyRevenue,
  getNetPosition,
  getRevenueByClient,
  listDocumentYears,
  resolvePeriod,
} from "@/lib/reports/queries";

export const metadata: Metadata = {
  title: "Reports",
  description: "Revenue, expenses, net position and tax.",
};

export const dynamic = "force-dynamic";

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

/**
 * `/reports` — the reporting surface behind the dashboard.
 *
 * §4.5 requires that expenses "feed into financial reporting so the user can see
 * net position, not just revenue", so revenue and the expense ledger are netted
 * off here, per currency, alongside the tax position (output tax charged less
 * input tax recovered) that the same two ledgers imply.
 *
 * Guarded on `view_financials`, which is the permission the accountant role
 * carries: reading the numbers is exactly what that role exists for.
 */
export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  await requirePermission("view_financials");

  const params = await searchParams;
  const period = resolvePeriod(firstParam(params.period) || undefined);

  const [years, netPosition, clientRevenue] = await Promise.all([
    listDocumentYears(),
    getNetPosition(period),
    getRevenueByClient(period, 10),
  ]);

  const primaryCurrency = netPosition[0]?.currency ?? "GBP";
  const monthly = netPosition.length > 0 ? await getMonthlyRevenue(period, primaryCurrency) : [];

  return (
    <>
      <PageHeader
        title="Reports"
        subtitle={`Revenue against costs for ${period.label.toLowerCase()}.`}
      />

      <div className="mb-lg">
        <PeriodPicker basePath="/reports" current={period.key} years={years} />
      </div>

      {netPosition.length === 0 ? (
        <EmptyState
          title="Nothing to report for this period"
          description="Once invoices are issued or expenses recorded inside this period, the net position and tax summary appear here."
          action={<TextLink href="/invoices/new">Create an invoice</TextLink>}
        />
      ) : (
        netPosition.map((row) => (
          <section key={row.currency} className="mb-xl">
            {netPosition.length > 1 ? (
              <h2 className="mb-sm font-display text-tagline text-ink">{row.currency}</h2>
            ) : null}

            <div className="grid grid-cols-1 gap-md sm:grid-cols-2 lg:grid-cols-4">
              {/*
                The two figures that come from a list of rows link to it. A
                summary the reader cannot open is a dead end — they either
                believe the number or they do not, and the page offers no way
                to check.

                "Net position" and "Tax balance" are derived from both lists at
                once, so there is no single ledger to send anyone to; they stay
                plain rather than pointing somewhere that only explains half the
                figure.
              */}
              <StatTile
                label="Revenue, net of tax"
                value={row.revenueNet}
                emphasis
                href="/invoices?filter=paid"
                hrefLabel="See the invoices behind this"
              />
              <StatTile
                label="Expenses, net of tax"
                value={row.expensesNet}
                href="/expenses"
                hrefLabel="See the expenses behind this"
              />
              <StatTile
                label="Net position"
                value={row.net}
                detail="Revenue less recorded costs"
              />
              <StatTile
                label="Tax balance"
                value={row.taxBalance}
                detail="Charged to clients, less recovered on costs"
              />
            </div>

            <Card className="mt-lg">
              <CardHeader
                title="Tax summary"
                description="What was charged, what was recovered, and the difference."
              />
              <Table className="mt-md">
                <THead>
                  <TRow>
                    <TH>Line</TH>
                    <TH numeric>Net</TH>
                    <TH numeric>Tax</TH>
                  </TRow>
                </THead>
                <TBody>
                  <TRow>
                    <TCell rowHeader>Issued documents</TCell>
                    <TCell numeric>
                      <MoneyText value={row.revenueNet} />
                    </TCell>
                    <TCell numeric>
                      <MoneyText value={row.taxCollected} />
                    </TCell>
                  </TRow>
                  <TRow>
                    <TCell rowHeader>Recorded expenses</TCell>
                    <TCell numeric>
                      <MoneyText value={row.expensesNet} />
                    </TCell>
                    <TCell numeric>
                      <MoneyText value={row.taxPaid} />
                    </TCell>
                  </TRow>
                  <TRow>
                    <TCell rowHeader className="text-body-strong">
                      Balance
                    </TCell>
                    <TCell numeric>
                      <MoneyText value={row.net} emphasis="strong" />
                    </TCell>
                    <TCell numeric>
                      <MoneyText value={row.taxBalance} emphasis="strong" />
                    </TCell>
                  </TRow>
                </TBody>
              </Table>
            </Card>
          </section>
        ))
      )}

      {monthly.length > 0 ? (
        <Card className="mb-lg">
          <CardHeader
            title="Revenue over time"
            description={`Invoiced and received by month, ${period.label.toLowerCase()}.`}
          />
          <div className="mt-lg">
            <RevenueBars rows={monthly} currency={primaryCurrency} />
          </div>
        </Card>
      ) : null}

      {clientRevenue.length > 0 ? (
        <Card padding="none">
          <div className="px-lg pt-lg">
            <CardHeader
              title="Revenue by client"
              description="Who the money came from, and what is still owed."
            />
          </div>
          <Table containerClassName="mt-md rounded-lg">
            <THead>
              <TRow>
                <TH>Client</TH>
                <TH numeric>Documents</TH>
                <TH numeric>Invoiced</TH>
                <TH numeric>Outstanding</TH>
              </TRow>
            </THead>
            <TBody>
              {clientRevenue.map((row) => (
                <TRow key={`${row.clientId}-${row.currency}`}>
                  <TCell rowHeader>
                    <TextLink href={`/clients/${row.clientId}`}>{row.clientName}</TextLink>
                  </TCell>
                  <TCell numeric>{row.documentCount}</TCell>
                  <TCell numeric>
                    <MoneyText value={row.invoiced} />
                  </TCell>
                  <TCell numeric>
                    {row.outstanding.amount === 0 ? (
                      <span className="text-ink-muted-48">—</span>
                    ) : (
                      <MoneyText value={row.outstanding} emphasis="strong" />
                    )}
                  </TCell>
                </TRow>
              ))}
            </TBody>
          </Table>
        </Card>
      ) : null}

      <p className="mt-lg text-caption text-ink-muted-48">
        Figures are derived from the documents and expenses in the database at the moment this page
        was loaded. Amounts in different currencies are reported separately and never converted.{" "}
        <TextLink href="/expenses" className="text-caption">
          Expense ledger
        </TextLink>
      </p>
    </>
  );
}
