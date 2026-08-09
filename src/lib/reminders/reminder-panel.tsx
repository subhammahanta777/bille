/**
 * The per-document reminder surface the task brief asks for: history plus a
 * manual "send reminder now" action.
 *
 * `src/app/(app)/documents/[documentId]` and `src/app/(app)/invoices/[documentId]`
 * are owned by another build wave (see this task's `blockers`) and could not
 * be edited here — so `ReminderPanel` is a self-contained, droppable unit:
 * `<ReminderPanel documentId={document.id} status={document.status} />`
 * inside the document detail page's existing layout is the entire
 * integration needed once that page imports it.
 */

import { Badge, Card, CardHeader, TBody, THead, TCell, TH, TRow, Table } from "@/components/ui";
import type { DocumentStatus } from "@/lib/documents/types";
import { formatInstant } from "@/lib/documents/types";

import { getReminderHistory } from "./queries";
import { SendReminderNowButton } from "./send-reminder-button";

function ruleLabel(offsetDays: number | null, manual: boolean): string {
  if (manual) return "Manual";
  if (offsetDays === null) return "—";
  if (offsetDays === 0) return "Due date";
  return offsetDays < 0 ? `${Math.abs(offsetDays)}d before due` : `${offsetDays}d after due`;
}

export interface ReminderPanelProps {
  documentId: string;
  status: DocumentStatus;
}

/** Server component: fetches the history itself, then renders the card. */
export async function ReminderPanel({ documentId, status }: ReminderPanelProps) {
  const history = await getReminderHistory(documentId);
  const canSend = status === "unpaid" || status === "overdue";

  return (
    <Card>
      <CardHeader
        title="Payment reminders"
        description="Every reminder sent for this invoice, automatic or manual."
        action={canSend ? <SendReminderNowButton documentId={documentId} /> : null}
      />

      <div className="mt-md">
        {history.length === 0 ? (
          <p className="text-caption text-ink-muted-48">
            {canSend
              ? "No reminder has been sent for this invoice yet."
              : "Reminders only apply to an unpaid or overdue invoice."}
          </p>
        ) : (
          <Table>
            <THead>
              <TRow>
                <TH>Rule</TH>
                <TH>Sent</TH>
                <TH>By</TH>
              </TRow>
            </THead>
            <TBody>
              {history.map((entry) => (
                <TRow key={entry.id}>
                  <TCell>
                    <Badge tone={entry.manual ? "neutral" : "quiet"}>
                      {ruleLabel(entry.offsetDays, entry.manual)}
                    </Badge>
                  </TCell>
                  <TCell nowrap>{formatInstant(entry.sentAt)}</TCell>
                  <TCell>{entry.sentBy ?? "Scheduled job"}</TCell>
                </TRow>
              ))}
            </TBody>
          </Table>
        )}
      </div>
    </Card>
  );
}

export { SendReminderNowButton };
