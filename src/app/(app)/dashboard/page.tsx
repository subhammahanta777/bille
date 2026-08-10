import type { Metadata } from "next";

import {
  Badge,
  ButtonLink,
  Card,
  CardHeader,
  EmptyState,
  MoneyText,
  PageHeader,
  StatusPill,
  TBody,
  TCell,
  TH,
  THead,
  TRow,
  Table,
  TextLink,
} from "@/components/ui";
import { GettingStarted } from "@/components/onboarding/getting-started";
import { ResumeDraftBanner } from "@/components/onboarding/resume-draft-banner";
import { getOnboardingStatus } from "@/lib/onboarding/status";
import { PeriodPicker } from "@/components/reports/period-picker";
import { RevenueBars } from "@/components/reports/revenue-bars";
import { CountTile, StatTile } from "@/components/reports/stat-tile";
import { currentUserCan, requireUser } from "@/lib/auth";
import { syncOverdueStatuses } from "@/lib/documents/queries";
import {
  DOCUMENT_STATUS_LABELS,
  DOCUMENT_TYPE_META,
  formatDate,
  statusPillFor,
  type DocumentType,
} from "@/lib/documents/types";
import {
  getDashboardSummary,
  getMonthlyRevenue,
  getOverdueDocuments,
  getRecentDocuments,
  getUpcomingRecurring,
  listDocumentYears,
  resolvePeriod,
} from "@/lib/reports/queries";
import { describeSchedule } from "@/lib/recurring/types";

export const metadata: Metadata = {
  title: "Dashboard",
  description: "Financial overview: invoiced, paid, outstanding and overdue.",
};

export const dynamic = "force-dynamic";

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

/**
 * `/dashboard` — the landing surface §4.1 requires: "totals for issued invoices,
 * paid amounts, and outstanding (unpaid) amounts, along with a breakdown of
 * overdue balances", filterable by period, with revenue over time and the
 * paid-versus-unpaid ratio shown visually.
 *
 * Every figure is computed from the documents, payments and expenses actually in
 * the database. There is no summary table and nothing is cached, so a payment
 * recorded thirty seconds ago is in these numbers.
 *
 * A user without `view_financials` (a narrowed team member) still gets the page:
 * the money tiles are replaced by the document counts they are allowed to see,
 * rather than the whole route refusing to render.
 */
export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const [user, params] = await Promise.all([requireUser(), searchParams]);

  // §4.2's overdue rule is a derivation; this is what keeps the stored column
  // honest on an install with no scheduler running.
  await syncOverdueStatuses();

  const canViewFinancials = await currentUserCan("view_financials");
  const period = resolvePeriod(firstParam(params.period) || undefined);
  const [years, onboarding] = await Promise.all([
    listDocumentYears(),
    getOnboardingStatus(user.businessId),
  ]);

  const [summary, recent, overdue, upcoming] = await Promise.all([
    canViewFinancials ? getDashboardSummary(period) : null,
    getRecentDocuments(6),
    canViewFinancials ? getOverdueDocuments(5) : [],
    getUpcomingRecurring(4),
  ]);

  const primaryCurrency = summary?.byCurrency[0]?.currency ?? "GBP";
  const monthly =
    canViewFinancials && summary && summary.byCurrency.length > 0
      ? await getMonthlyRevenue(period, primaryCurrency)
      : [];

  return (
    <>
      <PageHeader
        title={`Good to see you, ${user.name.split(" ")[0] ?? user.name}`}
        subtitle={`Where the business stands for ${period.label.toLowerCase()}.`}
        action={<ButtonLink href="/invoices/new">New invoice</ButtonLink>}
      />

      <ResumeDraftBanner />

      <GettingStarted status={onboarding} />

      <div className="mb-lg">
        <PeriodPicker basePath="/dashboard" current={period.key} years={years} />
      </div>

      {summary ? (
        summary.byCurrency.length === 0 ? (
          <EmptyState
            title="Nothing invoiced in this period"
            description="Raise an invoice and the totals for the period appear here — invoiced, received, outstanding and overdue."
            action={<ButtonLink href="/invoices/new">Create an invoice</ButtonLink>}
          />
        ) : (
          summary.byCurrency.map((totals) => (
            <section key={totals.currency} className="mb-lg">
              {summary.byCurrency.length > 1 ? (
                <h2 className="mb-sm font-display text-tagline text-ink">{totals.currency}</h2>
              ) : null}

              <div className="grid grid-cols-1 gap-md sm:grid-cols-2 lg:grid-cols-4">
                <StatTile
                  label="Invoiced"
                  value={totals.invoiced}
                  detail={`${summary.counts.issued} issued`}
                  emphasis
                />
                <StatTile
                  label="Received"
                  value={totals.paid}
                  detail={`${summary.counts.paid} settled in full`}
                />
                <StatTile
                  label="Outstanding"
                  value={totals.outstanding}
                  detail={`${summary.counts.unpaid} awaiting payment`}
                />
                <StatTile
                  label="Overdue"
                  value={totals.overdue}
                  detail={
                    summary.counts.overdue === 0
                      ? "Nothing past its due date"
                      : `${summary.counts.overdue} past the due date`
                  }
                />
              </div>
            </section>
          ))
        )
      ) : (
        /*
         * No `view_financials`: the money tiles are replaced by the counts this
         * account is allowed to see. Refusing the whole route would be the
         * wrong trade — the user still has documents to work on.
         */
        <div className="mb-lg grid grid-cols-1 gap-md sm:grid-cols-2">
          <CountTile
            label="Recent documents"
            value={recent.length}
            detail="Financial totals are not shown to your account."
          />
          <CountTile
            label="Recurring definitions"
            value={upcoming.length}
            detail="Scheduled billing you can see."
          />
        </div>
      )}

      {canViewFinancials && monthly.length > 0 ? (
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

      <div className="grid grid-cols-1 gap-lg lg:grid-cols-2">
        <Card padding="lg">
          <CardHeader
            title="Recent documents"
            action={<TextLink href="/documents" className="text-caption">See all</TextLink>}
          />
          {recent.length === 0 ? (
            <p className="mt-md text-body text-ink-muted-80">Nothing raised yet.</p>
          ) : (
            <Table className="mt-md">
              <THead>
                <TRow>
                  <TH nowrap>Number</TH>
                  <TH>Client</TH>
                  <TH nowrap>Status</TH>
                  <TH numeric>Amount</TH>
                </TRow>
              </THead>
              <TBody>
                {recent.map((row) => (
                  <TRow key={row.id}>
                    <TCell rowHeader nowrap>
                      <TextLink href={`/documents/${row.id}`}>
                        {row.number ?? DOCUMENT_TYPE_META[row.documentType as DocumentType].label}
                      </TextLink>
                    </TCell>
                    <TCell>
                      {row.clientName ?? <span className="text-ink-muted-48">—</span>}
                    </TCell>
                    <TCell nowrap>
                      <StatusPill
                        status={statusPillFor(row.status)}
                        label={DOCUMENT_STATUS_LABELS[row.status]}
                      />
                    </TCell>
                    <TCell numeric>
                      <MoneyText value={row.total} />
                    </TCell>
                  </TRow>
                ))}
              </TBody>
            </Table>
          )}
        </Card>

        <div className="flex flex-col gap-lg">
          {canViewFinancials ? (
            <Card>
              <CardHeader
                title="Needs chasing"
                description="Issued, past its due date and still owed."
              />
              {overdue.length === 0 ? (
                <p className="mt-md text-body text-ink-muted-80">
                  Nothing is overdue.
                </p>
              ) : (
                <ul className="mt-md flex flex-col gap-sm">
                  {overdue.map((row) => (
                    <li
                      key={row.id}
                      className="flex items-baseline justify-between gap-md border-b border-hairline pb-sm last:border-b-0 last:pb-0"
                    >
                      <span className="min-w-0">
                        <TextLink href={`/documents/${row.id}`}>{row.number ?? "Draft"}</TextLink>
                        <span className="ml-xs text-caption text-ink-muted-80">
                          {row.clientName}
                        </span>
                        <span className="block text-caption text-ink-muted-48">
                          Due {formatDate(row.dueDate)}
                        </span>
                      </span>
                      <MoneyText value={row.balance} emphasis="strong" />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}

          <Card>
            <CardHeader
              title="Scheduled next"
              action={<TextLink href="/recurring" className="text-caption">Recurring</TextLink>}
            />
            {upcoming.length === 0 ? (
              <p className="mt-md text-body text-ink-muted-80">No recurring billing set up.</p>
            ) : (
              <ul className="mt-md flex flex-col gap-sm">
                {upcoming.map((row) => (
                  <li
                    key={row.id}
                    className="flex items-baseline justify-between gap-md border-b border-hairline pb-sm last:border-b-0 last:pb-0"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-body text-ink">{row.name}</span>
                      <span className="text-caption text-ink-muted-48">
                        {row.clientName} ·{" "}
                        {describeSchedule(
                          row.interval as never,
                          row.intervalCount,
                        ).toLowerCase()}
                      </span>
                    </span>
                    <span className="whitespace-nowrap text-caption text-ink-muted-80">
                      {formatDate(row.nextRunDate)}
                      {row.autoSend ? (
                        <span className="ml-xs">
                          <Badge tone="strong">Auto</Badge>
                        </span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      {canViewFinancials && summary && summary.byCurrency.length === 0 ? null : (
        <p className="mt-lg text-caption text-ink-muted-48">
          Totals cover {period.label.toLowerCase()} and are recomputed on every visit. Amounts are
          never converted between currencies.{" "}
          <TextLink href="/reports" className="text-caption">
            Full reporting
          </TextLink>
        </p>
      )}
    </>
  );
}
