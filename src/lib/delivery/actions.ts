"use server";

/**
 * Send a document to its client (§4.2 "send") — the missing half of the
 * document lifecycle the render pipeline and email queue already support.
 *
 * The flow is: issue the document if it is still a draft (reusing the
 * existing numbering/status transition rather than a second implementation of
 * it), render it to a PDF through the same pipeline the download button and
 * the PDF route use, and hand it to the email queue with that PDF attached.
 * `sendEmail()` (called by the queue, inline or via the worker) already
 * records the delivery outcome on the audit trail; this action additionally
 * records the business event — "this document was sent" — right away, so the
 * document's History panel shows something even if delivery is only queued
 * and completes later.
 */

import { randomUUID } from "node:crypto";

import { refresh } from "next/cache";
import { z } from "zod";

import { isAuthorizationError, requirePermission, type AuthUser } from "@/lib/auth";
import { record as recordAudit } from "@/lib/audit/log";
import { issueDocumentAction } from "@/lib/documents/actions";
import { getDocumentDetail, type DocumentDetail } from "@/lib/documents/queries";
import { DOCUMENT_TYPE_META } from "@/lib/documents/types";
import { queueEmail } from "@/lib/email/queue";
import { EmailTemplateError } from "@/lib/email/send";
import { signPublicLinkToken } from "@/lib/public-links/token";
import { documentFilename } from "@/lib/render/format";
import { renderDocumentPdf } from "@/lib/render/render";
import { buildDocumentRenderModel } from "@/lib/render/view";
import { env } from "@/env";

import { sendDocumentInputSchema, type SendDocumentFormState } from "./schema";

function fieldErrorsFrom(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (!(key in errors)) errors[key] = issue.message;
  }
  return errors;
}

function failure(message: string, fieldErrors?: Record<string, string>): SendDocumentFormState {
  return { status: "error", message, fieldErrors };
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

export async function sendDocumentAction(
  _previousState: SendDocumentFormState,
  formData: FormData,
): Promise<SendDocumentFormState> {
  let user: AuthUser;
  try {
    user = await requirePermission("send_document");
  } catch (error) {
    if (isAuthorizationError(error)) return failure(error.message);
    throw error;
  }

  const parsed = sendDocumentInputSchema.safeParse({
    documentId: text(formData, "documentId"),
    subject: text(formData, "subject"),
    body: text(formData, "body"),
  });
  if (!parsed.success) {
    return failure("Check the highlighted fields and try again.", fieldErrorsFrom(parsed.error));
  }
  const { documentId, subject, body } = parsed.data;

  let document: DocumentDetail | null = await getDocumentDetail(documentId);
  if (!document) return failure("That document could not be found.");

  if (document.status === "cancelled") {
    return failure("A cancelled document cannot be sent.");
  }
  if (!document.client?.email) {
    return failure("This client has no email address on file — add one before sending.");
  }
  // Captured now, before the draft may be re-fetched below — the client (and
  // its email) never changes as part of issuing, but the reassignment below
  // would otherwise make TypeScript forget this null check happened.
  const clientName = document.client.contactPerson || document.client.companyName;
  const recipientAddress = document.client.email;

  if (document.status === "draft") {
    try {
      await issueDocumentAction(documentId);
    } catch (error) {
      const reference = randomUUID();
      console.error("Document issue failed before delivery", { reference, documentId, error });
      return failure(`This document could not be issued. Try again (reference ${reference}).`);
    }
    document = await getDocumentDetail(documentId);
    if (!document) return failure("That document could not be found.");
  }

  const model = await buildDocumentRenderModel(documentId);
  if (!model) return failure("That document could not be found.");

  let pdf: Buffer;
  try {
    pdf = await renderDocumentPdf(model);
  } catch (error) {
    console.error("PDF render failed while sending a document", { documentId, error });
    return failure("The PDF could not be generated. Nothing was sent.");
  }

  const meta = DOCUMENT_TYPE_META[document.documentType];

  let result;
  try {
    result = await queueEmail(
      "document_delivery",
      { name: clientName, address: recipientAddress },
      {
        documentTypeLabel: meta.label,
        documentNumber: document.number ?? "",
        clientName,
        issueDate: document.issueDate,
        dueDate: document.dueDate,
        total: document.total,
        amountDue: document.balance,
        // The public payable page, so the email carries a "View invoice"
        // button the client can actually open and pay from — not the owner's
        // authenticated route. Delivery only runs on an issued document, so the
        // token always resolves. Same fix the reminders got.
        viewUrl: `${env.APP_URL.replace(/\/+$/, "")}/pay/${signPublicLinkToken(documentId, null)}`,
        message: body,
        paymentInstructions: document.paymentInstructions,
      },
      {
        businessId: user.businessId,
        subjectOverride: subject,
        attachments: [
          {
            filename: documentFilename(meta.label, document.number),
            contentBase64: pdf.toString("base64"),
            contentType: "application/pdf",
          },
        ],
        entityType: "documents",
        entityId: documentId,
        actorId: user.id,
      },
    );
  } catch (error) {
    const message = error instanceof EmailTemplateError ? error.message : "The email could not be prepared.";
    await recordAudit({
      entityType: "documents",
      entityId: documentId,
      action: "status_changed",
      summary: `Could not be sent to ${recipientAddress}: ${message}`,
    });
    refresh();
    // `document` is never still a draft here — the branch above already
    // issued it, or it was issued already — so the number is real even
    // though the email itself could not be prepared.
    return failure(`The document was issued, but ${message.toLowerCase()}`);
  }

  await recordAudit({
    entityType: "documents",
    entityId: documentId,
    action: "sent",
    summary:
      result.status === "failed"
        ? `Could not be sent to ${recipientAddress}: ${result.error ?? "unknown error"}.`
        : result.status === "queued"
          ? `Queued for delivery to ${recipientAddress}.`
          : result.status === "written_to_mailbox"
            ? `Sent to ${recipientAddress} (written to the development mailbox — no SMTP server is configured).`
            : `Sent to ${recipientAddress}.`,
  });

  refresh();

  if (result.status === "failed") {
    const reference = randomUUID();
    console.error("Document delivery failed", { reference, documentId, error: result.error });
    return failure(`The document was issued, but the email could not be sent. Try again (reference ${reference}).`);
  }

  return {
    status: "success",
    message:
      result.status === "queued"
        ? `Queued for delivery to ${recipientAddress}.`
        : result.status === "written_to_mailbox"
          ? `Written to the development mailbox for ${recipientAddress} — no SMTP server is configured.`
          : `Sent to ${recipientAddress}.`,
  };
}
