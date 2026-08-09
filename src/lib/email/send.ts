import "server-only";

/**
 * `sendEmail()` — the one door every other module sends mail through.
 *
 * Three decisions live here and nowhere else:
 *
 *  1. **What to send.** `renderTemplate()` is the only way a message body is
 *     produced, so there is no path that emits arbitrary HTML.
 *  2. **Where it goes.** `resolveEmailConfig()` (env > stored > settings) says
 *     whether SMTP is even usable.
 *  3. **Real transport or the dev mailbox.** Outside production, or whenever
 *     SMTP is not configured, the message is written to `.mail/` and *never*
 *     handed to nodemailer's SMTP transport — the one rule in this file that
 *     may not be relaxed by a caller, because a caller cannot be trusted not to
 *     be a test.
 *
 * Every outcome — sent, written to the dev mailbox, or failed — is recorded on
 * the audit trail, because "delivery and failure recording" is the point of
 * this module existing at all. Recording never throws; `record()` already
 * guarantees that.
 */

import { env } from "@/env";
import { record as recordAudit } from "@/lib/audit/log";

import { formatAddress, isEmailAddress, resolveEmailConfig, shouldUseMailbox } from "./config";
import { readStoredSmtpConfig } from "./credential-store";
import { writeToMailbox } from "./mailbox";
import { resolveBrand } from "./brand";
import { readSettingsRow } from "./settings-read";
import { deliverViaSmtp } from "./transport";
import { EmailTemplateError, renderTemplate } from "./templates";
import type {
  EmailConfig,
  EmailRecipient,
  EmailTemplateData,
  EmailTemplateName,
  SendEmailOptions,
  SendResult,
} from "./types";

export { EmailTemplateError };

function addressString(recipient: EmailRecipient): string {
  return typeof recipient === "string" ? recipient : formatAddress(recipient);
}

function addressList(input: EmailRecipient | readonly EmailRecipient[] | undefined): string[] {
  if (input === undefined) return [];
  const list = Array.isArray(input) ? input : [input as EmailRecipient];
  return list.map(addressString);
}

/** Every address this send touches, for validation before anything is built. */
function bareAddress(recipient: EmailRecipient): string {
  return typeof recipient === "string" ? recipient : recipient.address;
}

/** Reads env, `businessId`'s credential file and settings row into one `EmailConfig`. */
export async function resolveConfig(businessId: string): Promise<EmailConfig> {
  const [stored, settingsRow] = await Promise.all([
    readStoredSmtpConfig(businessId),
    readSettingsRow(businessId),
  ]);

  return resolveEmailConfig({
    stored,
    env: {
      SMTP_HOST: process.env.SMTP_HOST,
      SMTP_PORT: process.env.SMTP_PORT,
      SMTP_SECURE: process.env.SMTP_SECURE,
      SMTP_USER: process.env.SMTP_USER,
      SMTP_PASSWORD: process.env.SMTP_PASSWORD,
      SMTP_ALLOW_INVALID_CERT: process.env.SMTP_ALLOW_INVALID_CERT,
      MAIL_FROM: process.env.MAIL_FROM,
      MAIL_FROM_NAME: process.env.MAIL_FROM_NAME,
      MAIL_REPLY_TO: process.env.MAIL_REPLY_TO,
    },
    settings: settingsRow,
  });
}

/**
 * Renders `template` with `data`, and delivers it to `to` — over real SMTP in
 * production with SMTP configured, or into the `.mail/` development mailbox
 * otherwise. Always returns; never throws for a delivery failure (only for
 * invalid template data, which is a caller bug, not a delivery outcome).
 */
export async function sendEmail<K extends EmailTemplateName>(
  template: K,
  to: EmailRecipient | readonly EmailRecipient[],
  data: EmailTemplateData[K],
  options: SendEmailOptions,
): Promise<SendResult> {
  const toList = Array.isArray(to) ? (to as readonly EmailRecipient[]) : [to as EmailRecipient];
  if (toList.length === 0) {
    throw new EmailTemplateError("sendEmail() needs at least one recipient.");
  }
  const invalidRecipient = toList.find((recipient) => !isEmailAddress(bareAddress(recipient)));
  if (invalidRecipient) {
    throw new EmailTemplateError(`"${bareAddress(invalidRecipient)}" is not a valid email address.`);
  }

  const [config, settingsRow] = await Promise.all([
    resolveConfig(options.businessId),
    readSettingsRow(options.businessId),
  ]);
  const brand = resolveBrand(settingsRow);
  const renderedTemplate = renderTemplate(template, brand, data);
  const rendered = options.subjectOverride
    ? { ...renderedTemplate, subject: options.subjectOverride }
    : renderedTemplate;

  const from = options.from ?? config.from;
  const replyTo = options.replyTo ?? config.replyTo ?? undefined;
  const bcc = [...addressList(options.bcc), ...(config.bcc ? [config.bcc] : [])];
  const recipients = toList.map(addressString);

  const mail = {
    from: formatAddress(from),
    to: recipients,
    cc: addressList(options.cc),
    bcc,
    replyTo,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    attachments: (options.attachments ?? []).map((attachment) => ({
      filename: attachment.filename,
      content: Buffer.from(attachment.contentBase64, "base64"),
      contentType: attachment.contentType,
    })),
  };

  const useMailbox = shouldUseMailbox(env.NODE_ENV, config);

  const auditEntity = () => ({
    entityType: options.entityType ?? "email",
    entityId: options.entityId ?? null,
    userId: options.actorId !== undefined ? options.actorId : null,
  });

  if (useMailbox) {
    try {
      const { emlPath } = await writeToMailbox(mail);
      await recordAudit({
        ...auditEntity(),
        action: "sent",
        summary: `"${rendered.subject}" written to the development mailbox for ${recipients.join(", ")}.`,
      });
      return {
        status: "written_to_mailbox",
        channel: "mailbox",
        template,
        recipients,
        subject: rendered.subject,
        messageId: null,
        mailboxPath: emlPath,
        error: null,
        errorCode: null,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await recordAudit({
        ...auditEntity(),
        action: "status_changed",
        summary: `"${rendered.subject}" could not be written to the development mailbox: ${message}`,
      });
      return {
        status: "failed",
        channel: "mailbox",
        template,
        recipients,
        subject: rendered.subject,
        messageId: null,
        mailboxPath: null,
        error: message,
        errorCode: null,
      };
    }
  }

  // `useMailbox` is false only when `isSmtpConfigured(config)` is true, which
  // guarantees `config.smtp` is non-null — see `resolveEmailConfig`.
  const result = await deliverViaSmtp(config.smtp!, mail);

  if (result.ok) {
    await recordAudit({
      ...auditEntity(),
      action: "sent",
      summary: `"${rendered.subject}" sent to ${recipients.join(", ")}.`,
    });
    return {
      status: "sent",
      channel: "smtp",
      template,
      recipients,
      subject: rendered.subject,
      messageId: typeof result.info?.messageId === "string" ? result.info.messageId : null,
      mailboxPath: null,
      error: null,
      errorCode: null,
    };
  }

  await recordAudit({
    ...auditEntity(),
    action: "status_changed",
    summary: `"${rendered.subject}" failed to send to ${recipients.join(", ")}: ${result.error}`,
  });
  return {
    status: "failed",
    channel: "smtp",
    template,
    recipients,
    subject: rendered.subject,
    messageId: null,
    mailboxPath: null,
    error: result.error,
    errorCode: result.code,
  };
}
