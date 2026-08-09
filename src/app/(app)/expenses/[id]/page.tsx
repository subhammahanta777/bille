import type { ReactNode } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import {
  Badge,
  Card,
  CardBody,
  CardHeader,
  MoneyText,
  PageHeader,
  SectionDivider,
  TextLink,
} from "@/components/ui";
import { currentUserCan } from "@/lib/auth";
import { expenseAmountsFromRow } from "@/lib/expenses/amounts";
import { PAYMENT_METHOD_LABELS, UNCATEGORISED_LABEL } from "@/lib/expenses/constants";
import { expenseValuesFromRecord } from "@/lib/expenses/form-schema";
import { formatIsoDate } from "@/lib/expenses/periods";
import { getExpenseById, listClientsForExpenses } from "@/lib/expenses/queries";

import { DeleteExpense } from "../delete-expense";
import { ExpenseForm } from "../expense-form";
import { ReceiptList } from "../receipt-list";

export const metadata: Metadata = {
  title: "Expense",
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `/expenses/[id]` — one expense, its receipts, and the editor.
 *
 * The id is shape-checked before it reaches the query: a `uuid` column rejects
 * "receipts" with a Postgres syntax error, and a 404 is the honest answer.
 */
export default async function ExpenseDetailPage({ params }: PageProps<"/expenses/[id]">) {
  const { id } = await params;
  if (!UUID_PATTERN.test(id)) notFound();

  const [expense, canManage] = await Promise.all([
    getExpenseById(id),
    currentUserCan("manage_expenses"),
  ]);

  if (!expense) notFound();

  const clients = await listClientsForExpenses();
  const amounts = expenseAmountsFromRow(expense);

  return (
    <>
      <PageHeader
        title={expense.vendor}
        subtitle={`${formatIsoDate(expense.expenseDate)} · ${expense.category ?? UNCATEGORISED_LABEL}`}
        eyebrow={<TextLink href="/expenses">Expenses</TextLink>}
        action={<MoneyText value={amounts.gross} emphasis="display" />}
      />

      <div className="flex flex-col gap-lg">
        <Card padding="md" tone="parchment">
          <dl className="grid grid-cols-2 gap-md sm:grid-cols-4">
            <Figure label="Net">
              <MoneyText value={amounts.net} emphasis="strong" />
            </Figure>
            <Figure
              label={
                expense.taxRatePercent
                  ? `Tax at ${Number(expense.taxRatePercent)}%`
                  : "Tax (from receipt)"
              }
            >
              <MoneyText value={amounts.tax} emphasis="strong" />
            </Figure>
            <Figure label="Total">
              <MoneyText value={amounts.gross} emphasis="strong" />
            </Figure>
            <Figure label="Paid by">
              <span className="text-body-strong text-ink">
                {expense.paymentMethod
                  ? PAYMENT_METHOD_LABELS[expense.paymentMethod]
                  : "Not recorded"}
              </span>
            </Figure>
          </dl>

          {expense.clientName || expense.isBillable ? (
            <div className="mt-md flex flex-wrap items-center gap-sm">
              {expense.clientName ? (
                <span className="text-caption text-ink-muted-80">
                  Attributed to {expense.clientName}
                </span>
              ) : null}
              {expense.isBillable ? <Badge tone="strong">Rebillable</Badge> : null}
            </div>
          ) : null}
        </Card>

        <Card padding="lg" className="max-w-[900px]">
          <CardHeader
            title="Details"
            description={
              canManage
                ? "Change anything here and save. Attaching a file adds another receipt."
                : "Read-only for your account."
            }
          />
          <CardBody>
            <ExpenseForm
              expenseId={expense.id}
              initialValues={expenseValuesFromRecord(expense)}
              clients={clients}
              readOnly={!canManage}
              submitLabel="Save changes"
            />
          </CardBody>
        </Card>

        <Card padding="lg" className="max-w-[900px]">
          <CardHeader
            title="Receipts"
            description="Served through an authenticated route — the file is never reachable by URL alone."
          />
          <CardBody>
            <ReceiptList receipts={expense.receipts} canManage={canManage} />
          </CardBody>
        </Card>

        <div className="max-w-[900px]">
          <SectionDivider spacing="sm" />
          <p className="text-caption text-ink-muted-48">
            Recorded {expense.createdByName ? `by ${expense.createdByName} ` : ""}
            on {formatIsoDate(expense.createdAt.toISOString().slice(0, 10))}
            {expense.updatedAt.getTime() - expense.createdAt.getTime() > 1000
              ? `, last changed ${formatIsoDate(expense.updatedAt.toISOString().slice(0, 10))}`
              : ""}
            .
          </p>
          {canManage ? (
            <div className="mt-md">
              <DeleteExpense expenseId={expense.id} />
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-caption text-ink-muted-80">{label}</dt>
      <dd className="mt-xxs">{children}</dd>
    </div>
  );
}
