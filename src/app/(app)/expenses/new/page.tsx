import type { Metadata } from "next";

import { Card, EmptyState, PageHeader, TextLink } from "@/components/ui";
import { currentUserCan } from "@/lib/auth";
import { requireExpenseAccess } from "@/lib/expenses/access";
import { blankExpenseValues } from "@/lib/expenses/form-schema";
import { todayIso } from "@/lib/expenses/periods";
import { listClientsForExpenses } from "@/lib/expenses/queries";

import { ExpenseForm } from "../expense-form";

export const metadata: Metadata = {
  title: "Record expense",
  description: "Record a business cost.",
};

/**
 * `/expenses/new`.
 *
 * The page checks `manage_expenses` to decide what to render; the Server Action
 * behind the form checks it again before it writes. The second check is the
 * real one — this one only decides whether to show a form or a refusal.
 */
export default async function NewExpensePage() {
  await requireExpenseAccess();

  if (!(await currentUserCan("manage_expenses"))) {
    return (
      <>
        <PageHeader
          title="Record expense"
          eyebrow={<TextLink href="/expenses">Expenses</TextLink>}
        />
        <EmptyState
          title="Your account cannot record expenses"
          description="You can view the expense ledger and its receipts, but adding to it is restricted. The account owner can change that."
          action={<TextLink href="/expenses">Back to expenses</TextLink>}
        />
      </>
    );
  }

  const clients = await listClientsForExpenses();

  return (
    <>
      <PageHeader
        title="Record expense"
        subtitle="What was bought, when, and how much tax you can recover."
        eyebrow={<TextLink href="/expenses">Expenses</TextLink>}
      />

      <Card padding="lg" className="max-w-[900px]">
        <ExpenseForm
          initialValues={blankExpenseValues({ expenseDate: todayIso() })}
          clients={clients}
          submitLabel="Save expense"
        />
      </Card>
    </>
  );
}
