/**
 * The template registry.
 *
 * One entry per `EmailTemplateName`: the zod shape its data must satisfy, and
 * the function that renders it. Two callers depend on the validation half:
 *
 *  - `sendEmail()`, so a caller that assembles data at runtime (a reminder rule
 *    reading a row, say) fails at the boundary with a readable message rather
 *    than emitting an email that says "undefined" to a client.
 *  - the BullMQ worker, which pulls a JSON payload out of Redis that may have
 *    been enqueued by an older deploy. Job data is *data*, and it is parsed.
 *
 * The whole module is pure. `pnpm test` renders every template here without a
 * database, a Redis or an SMTP server anywhere in sight.
 */

import { z } from "zod";

import {
  EMAIL_TEMPLATES,
  type EmailBrand,
  type EmailTemplateData,
  type EmailTemplateName,
  type RenderedEmail,
} from "../types";
import {
  renderInvitation,
  renderPasswordReset,
  renderSecurityNotice,
  renderVerification,
} from "./account";
import { renderDocumentDelivery, renderPaymentReminder } from "./documents";
import { renderRecurringGenerated } from "./recurring-generated";

/** `Money` as it survives JSON. Minor units are integers, never floats. */
const moneySchema = z.object({
  amount: z.number().int("Money must be integer minor units, never a float."),
  currency: z.string().regex(/^[A-Z]{3}$/, "Use an ISO 4217 code, e.g. GBP."),
});

const url = z.string().trim().min(1).max(2048);
const optionalText = (max: number) => z.string().trim().max(max).nullish();

const verificationSchema = z.object({
  name: optionalText(200),
  verifyUrl: url,
  expiresInHours: z.number().int().positive().max(720).optional(),
  newAddress: optionalText(320),
});

const invitationSchema = z.object({
  name: optionalText(200),
  inviterName: z.string().trim().min(1).max(200),
  roleLabel: z.string().trim().min(1).max(60),
  acceptUrl: url,
  expiresInHours: z.number().int().positive().max(720).optional(),
  message: optionalText(2000),
});

const passwordResetSchema = z.object({
  name: optionalText(200),
  resetUrl: url,
  expiresInMinutes: z.number().int().positive().max(10080).optional(),
  requestedFromIp: optionalText(64),
});

const securityNoticeSchema = z.object({
  name: optionalText(200),
  headline: z.string().trim().min(1).max(160),
  detail: z.string().trim().min(1).max(1000),
  occurredAt: z.string().trim().min(1),
  deviceLabel: optionalText(200),
  ipAddress: optionalText(64),
  actionUrl: z.string().trim().max(2048).nullish(),
  actionLabel: optionalText(60),
});

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use an ISO calendar date.");

const documentDeliverySchema = z.object({
  documentTypeLabel: z.string().trim().min(1).max(60),
  documentNumber: z.string().trim().min(1).max(60),
  clientName: z.string().trim().min(1).max(200),
  issueDate: isoDate,
  dueDate: isoDate.nullish(),
  total: moneySchema,
  amountDue: moneySchema,
  viewUrl: z.string().trim().max(2048).nullish(),
  message: optionalText(4000),
  paymentInstructions: optionalText(2000),
  locale: z.string().trim().min(2).max(20).optional(),
});

const recurringGeneratedSchema = z.object({
  name: optionalText(200),
  scheduleName: z.string().trim().min(1).max(200),
  documentNumber: optionalText(60),
  clientName: z.string().trim().min(1).max(200),
  viewUrl: url,
});

const paymentReminderSchema = z.object({
  documentTypeLabel: z.string().trim().min(1).max(60),
  documentNumber: z.string().trim().min(1).max(60),
  clientName: z.string().trim().min(1).max(200),
  dueDate: isoDate,
  amountDue: moneySchema,
  daysOverdue: z.number().int().min(-3650).max(3650),
  viewUrl: z.string().trim().max(2048).nullish(),
  message: optionalText(4000),
  paymentInstructions: optionalText(2000),
  locale: z.string().trim().min(2).max(20).optional(),
});

interface TemplateEntry<K extends EmailTemplateName> {
  /** Shown wherever a human picks a template — the test-email form, logs. */
  label: string;
  /** One line of what it is for, for the settings screen. */
  description: string;
  schema: z.ZodType<EmailTemplateData[K]>;
  render: (brand: EmailBrand, data: EmailTemplateData[K]) => RenderedEmail;
  /** Plausible data, so the settings screen can send a real test of any of them. */
  sample: () => EmailTemplateData[K];
}

type Registry = { [K in EmailTemplateName]: TemplateEntry<K> };

const TODAY = () => new Date().toISOString().slice(0, 10);

export const TEMPLATE_REGISTRY: Registry = {
  verification: {
    label: "Email verification",
    description: "Confirms a new address before an account or address change takes effect.",
    schema: verificationSchema as unknown as z.ZodType<EmailTemplateData["verification"]>,
    render: renderVerification,
    sample: () => ({
      name: "Alex Rowe",
      verifyUrl: "https://example.invalid/verify/sample-token",
      expiresInHours: 24,
    }),
  },
  invitation: {
    label: "Team invitation",
    description: "Invites a colleague to the account with a role.",
    schema: invitationSchema as unknown as z.ZodType<EmailTemplateData["invitation"]>,
    render: renderInvitation,
    sample: () => ({
      name: null,
      inviterName: "Alex Rowe",
      roleLabel: "Team member",
      acceptUrl: "https://example.invalid/invitations/sample-token",
      expiresInHours: 72,
      message: null,
    }),
  },
  password_reset: {
    label: "Password reset",
    description: "A one-time link to choose a new password.",
    schema: passwordResetSchema as unknown as z.ZodType<EmailTemplateData["password_reset"]>,
    render: renderPasswordReset,
    sample: () => ({
      name: "Alex Rowe",
      resetUrl: "https://example.invalid/reset/sample-token",
      expiresInMinutes: 60,
    }),
  },
  security_notice: {
    label: "Security notice",
    description: "Tells the account holder about a sign-in or a credential change.",
    schema: securityNoticeSchema as unknown as z.ZodType<EmailTemplateData["security_notice"]>,
    render: renderSecurityNotice,
    sample: () => ({
      name: "Alex Rowe",
      headline: "A new sign-in to your account",
      detail: "Your account was signed in to from a device we have not seen before.",
      occurredAt: new Date().toISOString(),
      deviceLabel: "Safari on macOS",
      ipAddress: "203.0.113.7",
    }),
  },
  document_delivery: {
    label: "Document delivery",
    description: "Sends an invoice, estimate or other document to a client.",
    schema: documentDeliverySchema as unknown as z.ZodType<EmailTemplateData["document_delivery"]>,
    render: renderDocumentDelivery,
    sample: () => ({
      documentTypeLabel: "Invoice",
      documentNumber: "INV-26-001",
      clientName: "Sample Client Ltd",
      issueDate: TODAY(),
      dueDate: TODAY(),
      total: { amount: 144000, currency: "GBP" },
      amountDue: { amount: 144000, currency: "GBP" },
      message: "This is a test message sent from the email settings screen.",
    }),
  },
  payment_reminder: {
    label: "Payment reminder",
    description: "Chases an invoice before or after its due date.",
    schema: paymentReminderSchema as unknown as z.ZodType<EmailTemplateData["payment_reminder"]>,
    render: renderPaymentReminder,
    sample: () => ({
      documentTypeLabel: "Invoice",
      documentNumber: "INV-26-001",
      clientName: "Sample Client Ltd",
      dueDate: TODAY(),
      amountDue: { amount: 144000, currency: "GBP" },
      daysOverdue: 7,
    }),
  },
  recurring_generated: {
    label: "Recurring invoice drafted",
    description: "Tells the owner a recurring schedule has drafted an invoice to review.",
    schema: recurringGeneratedSchema as unknown as z.ZodType<EmailTemplateData["recurring_generated"]>,
    render: renderRecurringGenerated,
    sample: () => ({
      name: "Alex Rowe",
      scheduleName: "Acme monthly retainer",
      documentNumber: null,
      clientName: "Sample Client Ltd",
      viewUrl: "https://example.invalid/invoices/sample-id",
    }),
  },
};

export class EmailTemplateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailTemplateError";
  }
}

/** Validates data against a template's contract, or throws with the reason. */
export function parseTemplateData<K extends EmailTemplateName>(
  template: K,
  data: unknown,
): EmailTemplateData[K] {
  const entry = TEMPLATE_REGISTRY[template];
  if (!entry) throw new EmailTemplateError(`Unknown email template "${String(template)}".`);

  const parsed = entry.schema.safeParse(data);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new EmailTemplateError(`Invalid data for the "${template}" email — ${detail}`);
  }
  return parsed.data;
}

/** Validate, then render. The only way a template is ever produced. */
export function renderTemplate<K extends EmailTemplateName>(
  template: K,
  brand: EmailBrand,
  data: unknown,
): RenderedEmail {
  const entry = TEMPLATE_REGISTRY[template];
  if (!entry) throw new EmailTemplateError(`Unknown email template "${String(template)}".`);
  return entry.render(brand, parseTemplateData(template, data));
}

/** For the settings screen's template picker. */
export const TEMPLATE_CHOICES = EMAIL_TEMPLATES.map((name) => ({
  value: name,
  label: TEMPLATE_REGISTRY[name].label,
  description: TEMPLATE_REGISTRY[name].description,
}));

export { renderInvitation, renderPasswordReset, renderSecurityNotice, renderVerification };
export { renderDocumentDelivery, renderPaymentReminder };
export { renderRecurringGenerated };
