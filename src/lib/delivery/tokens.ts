/**
 * `{{token}}` substitution for the subject/body templates stored on
 * `settings.documentEmailSubjectTemplate` / `documentEmailBodyTemplate`
 * (§5 "client communication settings").
 *
 * Deliberately pure — no database, no React — so the compose screen and the
 * server action that actually sends can both format the same way from the
 * same document facts.
 */

import { formatDate } from "@/lib/documents/types";
import { format as formatMoney, type Money } from "@/lib/money/money";

export interface DeliveryTokenSource {
  documentTypeLabel: string;
  number: string | null;
  businessName: string;
  clientContact: string;
  clientCompany: string;
  total: Money;
  issueDate: string;
  dueDate: string | null;
  locale: string;
}

/** What `{{...}}` may refer to in a subject or body template. */
export type DeliveryTokens = Record<
  "documentTypeLabel" | "number" | "businessName" | "clientContact" | "clientCompany" | "total" | "issueDate" | "dueDate",
  string
>;

export function buildDeliveryTokens(source: DeliveryTokenSource): DeliveryTokens {
  return {
    documentTypeLabel: source.documentTypeLabel,
    number: source.number ?? "draft",
    businessName: source.businessName,
    clientContact: source.clientContact,
    clientCompany: source.clientCompany,
    total: formatMoney(source.total, source.locale),
    issueDate: formatDate(source.issueDate),
    dueDate: source.dueDate ? formatDate(source.dueDate) : "—",
  };
}

/** Replaces every `{{token}}` it recognises; anything else is left as-is. */
export function applyDeliveryTokens(template: string, tokens: DeliveryTokens): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(tokens, key) ? tokens[key as keyof DeliveryTokens] : match,
  );
}

/** Used whenever settings carries no subject/body template of its own yet. */
export const DEFAULT_SUBJECT_TEMPLATE = "{{documentTypeLabel}} {{number}} from {{businessName}}";
export const DEFAULT_BODY_TEMPLATE =
  "Hello {{clientContact}},\n\nPlease find {{documentTypeLabel}} {{number}} attached, for {{total}}, due {{dueDate}}.\n\nThank you,\n{{businessName}}";
