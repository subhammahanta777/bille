import { notFound } from "next/navigation";

import { Card, CardHeader, EmptyState, PageHeader, TextLink } from "@/components/ui";
import { currentUserCan, requireUser } from "@/lib/auth";
import { getDocumentDetail } from "@/lib/documents/queries";
import { DOCUMENT_TYPE_META } from "@/lib/documents/types";
import { resolveBrand } from "@/lib/email/brand";
import { readSettingsRow } from "@/lib/email/settings-read";
import { renderTemplate } from "@/lib/email/templates";
import { signPublicLinkToken } from "@/lib/public-links/token";
import { env } from "@/env";

import { SendDocumentForm } from "./send-form";
import {
  DEFAULT_BODY_TEMPLATE,
  DEFAULT_SUBJECT_TEMPLATE,
  applyDeliveryTokens,
  buildDeliveryTokens,
} from "./tokens";

export interface SendDocumentViewProps {
  documentId: string;
  /** Where "Back" and "Cancel" return to — the type-appropriate detail page. */
  backHref: string;
}

/**
 * `/invoices/:id/send` and `/documents/:id/send` — preview the branded
 * delivery email, edit its subject and message (seeded from the settings
 * templates, §5 "client communication settings"), and send it with a PDF of
 * the document attached.
 *
 * Shared by both routes for the same reason `DocumentDetailView` is: one
 * component, one place the preview and the outgoing email can possibly agree.
 */
export async function SendDocumentView({ documentId, backHref }: SendDocumentViewProps) {
  const user = await requireUser();
  const canSend = await currentUserCan("send_document");
  if (!canSend) {
    return (
      <EmptyState
        title="You cannot send documents"
        description="Ask the account owner for access if you need to send this one."
        action={<TextLink href={backHref}>← Back</TextLink>}
      />
    );
  }

  const document = await getDocumentDetail(documentId);
  if (!document) notFound();

  const meta = DOCUMENT_TYPE_META[document.documentType];
  const settingsRow = await readSettingsRow(user.businessId);
  const brand = resolveBrand(settingsRow);

  if (document.status === "cancelled") {
    return (
      <>
        <PageHeader
          eyebrow={
            <TextLink href={backHref} className="text-caption">
              ← Back
            </TextLink>
          }
          title={`Send ${meta.label.toLowerCase()}`}
        />
        <EmptyState title="This document is cancelled" description="A cancelled document cannot be sent." />
      </>
    );
  }

  if (!document.client?.email) {
    return (
      <>
        <PageHeader
          eyebrow={
            <TextLink href={backHref} className="text-caption">
              ← Back
            </TextLink>
          }
          title={`Send ${meta.label.toLowerCase()}`}
        />
        <EmptyState
          title="This client has no email address"
          description="Add an email address to the client record before sending this document."
          action={
            document.client ? (
              <TextLink href={`/clients/${document.client.id}`}>Open the client</TextLink>
            ) : (
              <TextLink href={backHref}>← Back</TextLink>
            )
          }
        />
      </>
    );
  }

  const clientContact = document.client.contactPerson || document.client.companyName;
  const locale = settingsRow?.defaultLocale || "en-GB";

  const tokens = buildDeliveryTokens({
    documentTypeLabel: meta.label,
    number: document.number,
    businessName: brand.businessName,
    clientContact,
    clientCompany: document.client.companyName,
    total: document.total,
    issueDate: document.issueDate,
    dueDate: document.dueDate,
    locale,
  });

  const defaultSubject = applyDeliveryTokens(
    settingsRow?.documentEmailSubjectTemplate || DEFAULT_SUBJECT_TEMPLATE,
    tokens,
  );
  const defaultBody = applyDeliveryTokens(
    settingsRow?.documentEmailBodyTemplate || DEFAULT_BODY_TEMPLATE,
    tokens,
  );

  const preview = renderTemplate("document_delivery", brand, {
    documentTypeLabel: meta.label,
    documentNumber: document.number ?? "(numbered when sent)",
    clientName: clientContact,
    issueDate: document.issueDate,
    dueDate: document.dueDate,
    total: document.total,
    amountDue: document.balance,
    // Same payable link the sent email carries, so the owner's preview shows
    // the "View invoice" button the client will actually get.
    viewUrl: `${env.APP_URL.replace(/\/+$/, "")}/pay/${signPublicLinkToken(document.id, null)}`,
    message: defaultBody,
    paymentInstructions: document.paymentInstructions,
    locale,
  });

  return (
    <>
      <PageHeader
        eyebrow={
          <TextLink href={backHref} className="text-caption">
            ← Back to the document
          </TextLink>
        }
        title={`Send ${meta.label.toLowerCase()}${document.number ? ` ${document.number}` : ""}`}
        subtitle={`To ${document.client.companyName} — ${document.client.email}${
          document.status === "draft" ? ". Sending will issue and number this draft." : ""
        }`}
      />

      <div className="grid grid-cols-1 gap-lg lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Compose"
            description="Edit the subject and message. A PDF copy of the document is attached automatically."
          />
          <SendDocumentForm
            documentId={documentId}
            defaultSubject={defaultSubject}
            defaultBody={defaultBody}
            backHref={backHref}
          />
        </Card>

        <Card>
          <CardHeader title="Preview" description="How the client will see this email." />
          <iframe
            title="Email preview"
            srcDoc={preview.html}
            className="mt-md h-[640px] w-full rounded-sm border border-hairline bg-canvas"
          />
        </Card>
      </div>
    </>
  );
}
