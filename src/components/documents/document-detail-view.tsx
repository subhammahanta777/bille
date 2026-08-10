import { notFound } from "next/navigation";

import {
  Badge,
  ButtonLink,
  Card,
  CardHeader,
  MoneyText,
  PageHeader,
  SectionDivider,
  StatusPill,
  TBody,
  TCell,
  TFoot,
  TH,
  THead,
  TRow,
  Table,
  TextLink,
} from "@/components/ui";
import { currentUserCan, requireUser } from "@/lib/auth";
import { AUDIT_ACTION_LABELS, listAuditEntries } from "@/lib/audit/log";
import { InvoiceUpgradeNudge } from "@/components/billing/upgrade-nudge";
import { ShareLink } from "./share-link";
import { getDocumentDetail } from "@/lib/documents/queries";
import {
  DOCUMENT_STATUS_LABELS,
  DOCUMENT_TYPE_META,
  formatDate,
  formatInstant,
  statusPillFor,
} from "@/lib/documents/types";
import { money, toMajorString } from "@/lib/money/money";

import { AttachmentPanel } from "./attachment-panel";
import { DocumentActions } from "./document-actions";
import { DeletePaymentButton, PaymentPanel } from "./payment-panel";

/**
 * One document, in full: the header facts, its lines, the totals the money
 * engine produced, the payments recorded against it, and the audit trail of
 * everything that has happened to it (§6).
 *
 * Shared by `/documents/[id]` and `/invoices/[id]` — the client directory links
 * invoices to one and everything else to the other, and a second copy of this
 * screen would be a second place for a total to be rendered differently.
 */
export async function DocumentDetailView({ documentId }: { documentId: string }) {
  const document = await getDocumentDetail(documentId);
  if (!document) notFound();

  const [user, canEdit, canSend, canDelete, canPayments, canCreate, trail] = await Promise.all([
    requireUser(),
    currentUserCan("edit_document"),
    currentUserCan("send_document"),
    currentUserCan("delete_document"),
    currentUserCan("manage_payments"),
    currentUserCan("create_document"),
    listAuditEntries({ entityType: "documents", entityId: documentId, limit: 12 }).catch(() => []),
  ]);

  const meta = DOCUMENT_TYPE_META[document.documentType];
  const isDraft = document.status === "draft";
  const settled = document.balance.amount <= 0;

  return (
    <>
      <PageHeader
        eyebrow={
          <TextLink href="/documents" className="text-caption">
            ← All documents
          </TextLink>
        }
        title={document.number ?? `${meta.label} (draft)`}
        subtitle={
          document.client ? (
            <>
              {meta.label} for{" "}
              <TextLink href={`/clients/${document.client.id}`}>
                {document.client.companyName}
              </TextLink>
            </>
          ) : (
            `${meta.label} — no client chosen yet`
          )
        }
        action={
          <div className="flex flex-col items-end gap-sm">
            <div className="flex items-center gap-sm">
              <StatusPill
                status={statusPillFor(document.status)}
                label={DOCUMENT_STATUS_LABELS[document.status]}
              />
              {isDraft && canEdit ? (
                <ButtonLink href={`/documents/${document.id}/edit`} size="compact">
                  Edit
                </ButtonLink>
              ) : null}
            </div>

            <DocumentActions
              documentId={document.id}
              documentType={document.documentType}
              status={document.status}
              hasClient={Boolean(document.client)}
              outstandingMinorUnits={document.balance.amount}
              can={{
                edit: canEdit,
                send: canSend,
                delete: canDelete,
                payments: canPayments,
                create: canCreate,
              }}
            />
          </div>
        }
      />

      <InvoiceUpgradeNudge
        businessId={user.businessId}
        documentType={document.documentType}
        status={document.status}
      />

      {meta.billable && canSend && !isDraft && document.status !== "cancelled" ? (
        <ShareLink documentId={document.id} />
      ) : null}

      <div className="grid grid-cols-1 gap-lg lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-lg">
          <Card padding="none">
            <Table containerClassName="rounded-lg">
              <THead>
                <TRow>
                  <TH>Description</TH>
                  <TH numeric>Qty</TH>
                  <TH nowrap>Unit</TH>
                  <TH numeric>Unit price</TH>
                  <TH numeric>Discount</TH>
                  <TH numeric>Tax</TH>
                  <TH numeric>Line total</TH>
                </TRow>
              </THead>

              <TBody>
                {document.lines.map((line) => (
                  <TRow key={line.id}>
                    <TCell rowHeader>{line.description}</TCell>
                    <TCell numeric>{trimNumber(line.quantity)}</TCell>
                    <TCell nowrap>{line.unit ?? "—"}</TCell>
                    <TCell numeric>{trimNumber(line.unitPrice)}</TCell>
                    <TCell numeric>
                      {Number(line.discountPercent) === 0 ? (
                        <span className="text-ink-muted-48">—</span>
                      ) : (
                        `${trimNumber(line.discountPercent)}%`
                      )}
                    </TCell>
                    <TCell numeric>{trimNumber(line.taxRatePercent)}%</TCell>
                    <TCell numeric>
                      <MoneyText value={line.total} />
                    </TCell>
                  </TRow>
                ))}
              </TBody>

              <TFoot>
                <TRow>
                  <TCell colSpan={6} className="text-caption-strong">
                    Subtotal
                  </TCell>
                  <TCell numeric>
                    <MoneyText value={document.subtotal} />
                  </TCell>
                </TRow>
                {document.discountTotal.amount !== 0 ? (
                  <TRow>
                    <TCell colSpan={6} className="text-caption-strong">
                      Discount
                    </TCell>
                    <TCell numeric>
                      <MoneyText value={document.discountTotal} />
                    </TCell>
                  </TRow>
                ) : null}
                {document.taxBreakdown.map((row) => (
                  <TRow key={row.ratePercent}>
                    <TCell colSpan={6} className="text-caption-strong">
                      Tax at {trimNumber(row.ratePercent)}%
                      <span className="ml-xs text-caption text-ink-muted-80">
                        on <MoneyText value={money(row.netAmount, document.currency)} emphasis="muted" />
                      </span>
                    </TCell>
                    <TCell numeric>
                      <MoneyText value={money(row.taxAmount, document.currency)} />
                    </TCell>
                  </TRow>
                ))}
                <TRow>
                  <TCell colSpan={6} className="text-body-strong">
                    Total
                  </TCell>
                  <TCell numeric>
                    <MoneyText value={document.total} emphasis="strong" />
                  </TCell>
                </TRow>
                {document.deposit.amount !== 0 ? (
                  <TRow>
                    <TCell colSpan={6} className="text-caption-strong">
                      Deposit requested
                      {document.depositPercent ? ` (${trimNumber(document.depositPercent)}%)` : ""}
                    </TCell>
                    <TCell numeric>
                      <MoneyText value={document.deposit} />
                    </TCell>
                  </TRow>
                ) : null}
              </TFoot>
            </Table>
          </Card>

          {document.notes || document.footerText || document.paymentInstructions ? (
            <Card>
              <CardHeader title="Notes" />
              {document.notes ? (
                <p className="mt-md whitespace-pre-wrap text-body text-ink">{document.notes}</p>
              ) : null}
              {document.paymentInstructions ? (
                <p className="mt-md whitespace-pre-wrap text-body text-ink-muted-80">
                  {document.paymentInstructions}
                </p>
              ) : null}
              {document.footerText ? (
                <p className="mt-md whitespace-pre-wrap text-caption text-ink-muted-80">
                  {document.footerText}
                </p>
              ) : null}
            </Card>
          ) : null}

          <Card>
            <CardHeader
              title="Payments"
              description={
                settled
                  ? "This document is settled in full."
                  : `Outstanding ${toMajorString(document.balance)} ${document.currency}.`
              }
            />

            {document.payments.length === 0 ? (
              <p className="mt-md text-body text-ink-muted-80">Nothing received yet.</p>
            ) : (
              <Table className="mt-md">
                <THead>
                  <TRow>
                    <TH nowrap>Date</TH>
                    <TH nowrap>Method</TH>
                    <TH>Reference</TH>
                    <TH numeric>Amount</TH>
                    {canPayments ? <TH /> : null}
                  </TRow>
                </THead>
                <TBody>
                  {document.payments.map((payment) => (
                    <TRow key={payment.id}>
                      <TCell nowrap>{formatInstant(payment.paidAt)}</TCell>
                      <TCell nowrap>{payment.method.replace("_", " ")}</TCell>
                      <TCell>
                        {payment.reference ?? <span className="text-ink-muted-48">—</span>}
                      </TCell>
                      <TCell numeric>
                        <MoneyText value={payment.amount} />
                      </TCell>
                      {canPayments ? (
                        <TCell className="text-right text-caption">
                          <DeletePaymentButton paymentId={payment.id} />
                        </TCell>
                      ) : null}
                    </TRow>
                  ))}
                </TBody>
              </Table>
            )}

            {canPayments && !isDraft && meta.billable && !settled ? (
              <>
                <SectionDivider spacing="md" label="Record a payment" />
                <PaymentPanel
                  documentId={document.id}
                  outstandingMajor={toMajorString(document.balance)}
                  currency={document.currency}
                />
              </>
            ) : null}
          </Card>

          <Card>
            <CardHeader
              title="Attachments"
              description="Images attached to this document — served through an authenticated route only."
            />
            <div className="mt-md">
              <AttachmentPanel
                documentId={document.id}
                attachments={document.attachments}
                canManage={canEdit}
              />
            </div>
          </Card>
        </div>

        <div className="flex flex-col gap-lg">
          <Card>
            <CardHeader title="Details" />
            <dl className="mt-md flex flex-col gap-sm">
              <Detail label="Type" value={meta.label} />
              <Detail label="Issued" value={formatDate(document.issueDate)} />
              {document.deliveryDate ? (
                <Detail label="Delivered" value={formatDate(document.deliveryDate)} />
              ) : null}
              <Detail label="Due" value={formatDate(document.dueDate)} />
              <Detail label="Currency" value={document.currency} />
              {document.reference ? (
                <Detail label="Your reference" value={document.reference} />
              ) : null}
              {document.themeName ? <Detail label="Theme" value={document.themeName} /> : null}
              {document.createdBy ? <Detail label="Raised by" value={document.createdBy} /> : null}
              <Detail label="Last changed" value={formatInstant(document.updatedAt)} />
            </dl>
          </Card>

          {document.client ? (
            <Card>
              <CardHeader title="Client" />
              <div className="mt-md flex flex-col gap-xxs text-body text-ink">
                <TextLink href={`/clients/${document.client.id}`}>
                  {document.client.companyName}
                </TextLink>
                {document.client.contactPerson ? (
                  <span className="text-ink-muted-80">{document.client.contactPerson}</span>
                ) : null}
                {document.client.email ? (
                  <span className="text-ink-muted-80">{document.client.email}</span>
                ) : null}
                {document.client.phone ? (
                  <span className="text-ink-muted-80">{document.client.phone}</span>
                ) : null}
                {document.client.taxNumber ? (
                  <span className="text-caption text-ink-muted-48">
                    VAT {document.client.taxNumber}
                  </span>
                ) : null}
              </div>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="History" description="Every change recorded against this document." />
            {trail.length === 0 ? (
              <p className="mt-md text-caption text-ink-muted-80">Nothing recorded yet.</p>
            ) : (
              <ul className="mt-md flex flex-col gap-sm">
                {trail.map((entry) => (
                  <li key={entry.id} className="flex flex-col gap-xxs border-b border-hairline pb-sm last:border-b-0 last:pb-0">
                    <span className="flex items-center gap-xs">
                      <Badge tone="neutral">{AUDIT_ACTION_LABELS[entry.action]}</Badge>
                      <span className="text-caption text-ink-muted-48">
                        {formatInstant(entry.createdAt)}
                      </span>
                    </span>
                    {entry.summary ? (
                      <span className="text-caption text-ink-muted-80">{entry.summary}</span>
                    ) : null}
                    {entry.userName ? (
                      <span className="text-caption text-ink-muted-48">{entry.userName}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-md">
      <dt className="text-caption text-ink-muted-80">{label}</dt>
      <dd className="text-body text-ink">{value}</dd>
    </div>
  );
}

/**
 * Trims the trailing zeros Postgres' `numeric` hands back ("18.500000" → "18.5")
 * without going near `Number()`, which would turn a stored decimal into a float.
 */
function trimNumber(value: string): string {
  if (!value.includes(".")) return value;
  return value.replace(/\.?0+$/, "");
}
