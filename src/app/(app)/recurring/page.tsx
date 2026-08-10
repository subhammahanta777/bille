import type { Metadata } from "next";

import {
  Badge,
  ButtonLink,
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
import { currentUserCan } from "@/lib/auth";
import { formatDate } from "@/lib/documents/types";
import { listRecurringInvoices } from "@/lib/recurring/queries";
import { describeSchedule } from "@/lib/recurring/types";

import { RecurringRowActions, RunDueButton } from "./recurring-controls";

export const metadata: Metadata = {
  title: "Recurring",
  description: "Scheduled billing and upcoming invoices.",
};

export const dynamic = "force-dynamic";

/**
 * `/recurring` — §4.3's "dedicated list" of scheduled billing.
 *
 * Each row is a live definition: its client, its interval, when it next runs and
 * what it will be worth. The amount is computed from the template lines by the
 * money engine at read time, so it is always the current price list rather than
 * a figure written down when the definition was created.
 */
export default async function RecurringPage() {
  const [definitions, canCreate] = await Promise.all([
    listRecurringInvoices(),
    currentUserCan("create_document"),
  ]);

  const dueCount = definitions.filter((definition) => definition.isDue).length;

  return (
    <>
      <PageHeader
        title="Recurring invoices"
        subtitle={
          dueCount === 0
            ? "Scheduled billing. Nothing is due right now."
            : dueCount === 1
              ? "One definition is due to be generated."
              : `${dueCount} definitions are due to be generated.`
        }
        action={
          canCreate ? (
            <div className="flex items-center gap-sm">
              {definitions.length > 0 ? <RunDueButton /> : null}
              <ButtonLink href="/recurring/new" size="compact">New recurring invoice</ButtonLink>
            </div>
          ) : null
        }
      />

      {definitions.length === 0 ? (
        <EmptyState
          title="No recurring billing set up"
          description="A recurring definition holds a client, a set of lines and a schedule, and produces an invoice at every interval."
          action={canCreate ? <TextLink href="/recurring/new">Create a recurring invoice</TextLink> : undefined}
        />
      ) : (
        <div className="rounded-lg border border-hairline">
          <Table containerClassName="rounded-lg">
            <THead>
              <TRow>
                <TH>Definition</TH>
                <TH>Client</TH>
                <TH nowrap>Schedule</TH>
                <TH nowrap>Next invoice</TH>
                <TH nowrap>Last run</TH>
                <TH numeric>Amount</TH>
                <TH nowrap>State</TH>
                {canCreate ? <TH /> : null}
              </TRow>
            </THead>

            <TBody>
              {definitions.map((definition) => (
                <TRow key={definition.id}>
                  <TCell rowHeader>
                    {definition.name}
                    <span className="mt-xxs block text-caption text-ink-muted-48">
                      {definition.lineCount === 1 ? "1 line" : `${definition.lineCount} lines`} ·
                      due {definition.dueInDays} days after issue
                    </span>
                  </TCell>

                  <TCell>
                    <TextLink href={`/clients/${definition.clientId}`}>
                      {definition.clientName}
                    </TextLink>
                  </TCell>

                  <TCell nowrap>
                    {describeSchedule(definition.interval, definition.intervalCount)}
                  </TCell>

                  <TCell nowrap>
                    {formatDate(definition.nextRunDate)}
                    {definition.isDue ? (
                      <span className="ml-xs">
                        <Badge tone="strong">Due</Badge>
                      </span>
                    ) : null}
                  </TCell>

                  <TCell nowrap>
                    {definition.lastRunDate ? (
                      formatDate(definition.lastRunDate)
                    ) : (
                      <span className="text-ink-muted-48">Never</span>
                    )}
                  </TCell>

                  <TCell numeric>
                    <MoneyText value={definition.amount} />
                  </TCell>

                  <TCell nowrap>
                    <Badge tone={definition.isActive ? "neutral" : "quiet"}>
                      {definition.isActive ? "Active" : "Paused"}
                    </Badge>
                    {definition.autoSend ? (
                      <span className="ml-xs">
                        <Badge tone="strong">Auto-send</Badge>
                      </span>
                    ) : null}
                  </TCell>

                  {canCreate ? (
                    <TCell className="text-right">
                      <RecurringRowActions
                        recurringInvoiceId={definition.id}
                        isActive={definition.isActive}
                      />
                    </TCell>
                  ) : null}
                </TRow>
              ))}
            </TBody>
          </Table>
        </div>
      )}

      <p className="mt-md text-caption text-ink-muted-48">
        Generated invoices are created as drafts unless the definition is set to auto-send, so
        nothing is issued to a client without somebody looking at it first.
      </p>
    </>
  );
}
