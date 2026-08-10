/**
 * The email vocabulary.
 *
 * Deliberately **pure**: no database, no `server-only`, no nodemailer import.
 * The settings screen is a client component, the BullMQ worker runs outside
 * Next, and the unit tests run in plain Node — all three need these shapes.
 */

import type { Money } from "@/lib/money/money";

/* -------------------------------------------------------------------------- */
/* Templates                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Every transactional message the product can send.
 *
 * Adding a name here is a compile error everywhere until the template registry
 * and its data shape are filled in, which is the point: there is no "generic
 * send arbitrary HTML" door.
 */
export const EMAIL_TEMPLATES = [
  "verification",
  "invitation",
  "password_reset",
  "security_notice",
  "document_delivery",
  "payment_reminder",
  "recurring_generated",
] as const;

export type EmailTemplateName = (typeof EMAIL_TEMPLATES)[number];

export function isEmailTemplateName(value: unknown): value is EmailTemplateName {
  return typeof value === "string" && (EMAIL_TEMPLATES as readonly string[]).includes(value);
}

/** Money as it survives a JSON round-trip through Redis. Same shape as `Money`. */
export type SerialisedMoney = Money;

export interface VerificationData {
  /** The person's name, when known. Emails address a stranger politely, not blankly. */
  name?: string | null;
  /** Absolute URL carrying the one-time token. Built by the lifecycle agent. */
  verifyUrl: string;
  expiresInHours?: number;
  /** Set when this is a re-verification of a *changed* address. */
  newAddress?: string | null;
}

export interface InvitationData {
  name?: string | null;
  inviterName: string;
  roleLabel: string;
  acceptUrl: string;
  expiresInHours?: number;
  /** Free-text note from the person sending the invitation. */
  message?: string | null;
}

export interface PasswordResetData {
  name?: string | null;
  resetUrl: string;
  expiresInMinutes?: number;
  requestedFromIp?: string | null;
}

export interface SecurityNoticeData {
  name?: string | null;
  /** One line: "A new sign-in from Chrome on macOS". */
  headline: string;
  /** A sentence or two of context. */
  detail: string;
  /** ISO instant. Rendered in UTC so the record is unambiguous. */
  occurredAt: string;
  deviceLabel?: string | null;
  ipAddress?: string | null;
  actionUrl?: string | null;
  actionLabel?: string | null;
}

export interface DocumentDeliveryData {
  /** "Invoice", "Estimate", … — already localised by the caller. */
  documentTypeLabel: string;
  documentNumber: string;
  clientName: string;
  /** ISO calendar dates (yyyy-mm-dd). */
  issueDate: string;
  dueDate?: string | null;
  total: SerialisedMoney;
  amountDue: SerialisedMoney;
  /** Absolute link to the client-facing document view, when one exists. */
  viewUrl?: string | null;
  /** The covering note the sender typed. */
  message?: string | null;
  paymentInstructions?: string | null;
  locale?: string;
}

export interface PaymentReminderData {
  documentTypeLabel: string;
  documentNumber: string;
  clientName: string;
  dueDate: string;
  amountDue: SerialisedMoney;
  /** Positive when the due date has passed, negative when it is still ahead. */
  daysOverdue: number;
  viewUrl?: string | null;
  message?: string | null;
  paymentInstructions?: string | null;
  locale?: string;
}

export interface RecurringGeneratedData {
  /** The owner's name, when known — the greeting addresses them. */
  name?: string | null;
  /** The recurring definition that drafted this invoice, e.g. "Acme retainer". */
  scheduleName: string;
  /** The invoice number when one was allocated; null for a draft, which has none yet. */
  documentNumber?: string | null;
  clientName: string;
  /** Absolute link to the owner's *authenticated* document view — this is the
   * owner's own notice, not the client's, so it is the in-app route, never the
   * public `/pay/[token]` link a client-facing template would use. */
  viewUrl: string;
}

/** The data each template requires, keyed by template name. */
export interface EmailTemplateData {
  verification: VerificationData;
  invitation: InvitationData;
  password_reset: PasswordResetData;
  security_notice: SecurityNoticeData;
  document_delivery: DocumentDeliveryData;
  payment_reminder: PaymentReminderData;
  recurring_generated: RecurringGeneratedData;
}

/* -------------------------------------------------------------------------- */
/* Messages                                                                   */
/* -------------------------------------------------------------------------- */

export interface EmailAddress {
  name?: string;
  address: string;
}

export type EmailRecipient = string | EmailAddress;

export interface EmailAttachment {
  filename: string;
  /** Base64 — the payload has to survive JSON serialisation into Redis. */
  contentBase64: string;
  contentType: string;
}

/** What a template produces. All three parts are always present. */
export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/** Business identity a template renders around, resolved from settings. */
export interface EmailBrand {
  businessName: string;
  /** Absolute origin, used for links and the footer. */
  appUrl: string;
  supportEmail: string | null;
  websiteUrl: string | null;
  /** Postal address lines for the footer. Empty when not configured. */
  addressLines: readonly string[];
}

export interface SendEmailOptions {
  /**
   * Which business is sending — resolves the SMTP credentials, sender
   * identity and brand this message renders with, and is stamped on the
   * audit entry. Every business sends as itself, so this is never optional:
   * a job with no business to send for has nothing to resolve `from` against.
   */
  businessId: string;
  cc?: EmailRecipient | readonly EmailRecipient[];
  bcc?: EmailRecipient | readonly EmailRecipient[];
  replyTo?: string;
  attachments?: readonly EmailAttachment[];
  /**
   * Who caused this send. The audit trail resolves the actor from the session
   * when it can; a worker has no session, so the job carries the id.
   */
  actorId?: string | null;
  /** The record this message is about, for the audit trail. */
  entityType?: string | null;
  entityId?: string | null;
  /** Overrides the configured From identity. Rarely needed. */
  from?: EmailAddress;
  /**
   * Overrides the template's own computed subject line. Used by a caller that
   * lets a human edit the subject before sending (the document "send" compose
   * screen) while the body still renders through the template. Every other
   * caller leaves this unset and gets the template's subject unchanged.
   */
  subjectOverride?: string;
}

export type DeliveryChannel = "smtp" | "mailbox";

export interface SendResult {
  /** `mailbox` means the message was written to `.mail/`, not transmitted. */
  status: "sent" | "written_to_mailbox" | "failed";
  channel: DeliveryChannel;
  template: EmailTemplateName;
  recipients: readonly string[];
  subject: string;
  messageId: string | null;
  /** Absolute path of the `.eml`, when the dev mailbox handled it. */
  mailboxPath: string | null;
  /** The transport's own error text, verbatim. Null on success. */
  error: string | null;
  errorCode: string | null;
}

export interface QueueResult {
  /**
   * `queued` — accepted by Redis, a worker will deliver it.
   * `sent` / `written_to_mailbox` — Redis was unreachable and the message was
   * delivered inline instead, so nothing was silently dropped.
   * `failed` — neither worked; `error` says why.
   */
  status: "queued" | "sent" | "written_to_mailbox" | "failed";
  jobId: string | null;
  error: string | null;
}

/* -------------------------------------------------------------------------- */
/* Transport configuration                                                    */
/* -------------------------------------------------------------------------- */

/** Where a configuration value came from. Shown on the settings screen. */
export type ConfigSource = "environment" | "stored" | "settings" | "default";

export interface SmtpCredentials {
  host: string;
  port: number;
  /** True for implicit TLS (465). False means STARTTLS on 587/25. */
  secure: boolean;
  username: string;
  password: string;
  /** Accept a self-signed certificate. Off unless the operator turns it on. */
  allowInvalidCertificate: boolean;
}

/** The fully resolved transport, ready to hand to nodemailer. */
export interface EmailConfig {
  smtp: SmtpCredentials | null;
  from: EmailAddress;
  replyTo: string | null;
  bcc: string | null;
  /** Why sending is not possible, when it is not. Empty when configured. */
  problems: readonly string[];
  sources: Readonly<Record<"smtp" | "from" | "replyTo", ConfigSource>>;
}

export function isSmtpConfigured(config: EmailConfig): boolean {
  return config.smtp !== null && config.problems.length === 0;
}
