/**
 * Every string a rendered document prints that started life as a number.
 *
 * One rule: **money is formatted here, once, through `src/lib/money`.** The
 * preview, the email and the PDF all call these functions with the same
 * `DocumentView`, which is what makes "£1,234.50" the same nine characters in
 * all three. Nothing in the template concatenates a currency symbol, and
 * nothing anywhere calls `toFixed` on an amount.
 *
 * Pure — no React, no database — so the identity test can assert on the strings
 * directly.
 */

import { decimal, format as formatMoneyValue, type Money } from "@/lib/money/money";
import { minorUnitExponent } from "@/lib/money/currency";

/** "£1,234.50". The only way an amount becomes text. */
export function formatMoney(value: Money, locale: string): string {
  return formatMoneyValue(value, locale);
}

/**
 * A unit price, which may legitimately carry more decimals than the currency
 * does (£0.0125 per API call — see the schema note on `unit_price`).
 *
 * Trailing zeros are trimmed to the currency's own precision, then any *extra*
 * significant decimals are kept, up to six. Parsing runs through the money
 * engine's decimal, so the string is read exactly; the float only appears at
 * the `Intl` boundary, exactly as `format()` itself does it.
 */
export function formatUnitPrice(major: string, currency: string, locale: string): string {
  const parsed = decimal(major);
  const exponent = minorUnitExponent(currency);
  const trimmed = parsed.toDecimalPlaces(6).toString();
  const decimals = trimmed.includes(".") ? (trimmed.split(".")[1]?.length ?? 0) : 0;

  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: exponent,
    maximumFractionDigits: Math.max(exponent, Math.min(decimals, 6)),
  }).format(parsed.toNumber());
}

/** "1", "2.5", "0.75" — quantities keep their precision but lose padding. */
export function formatQuantity(value: string, locale: string): string {
  const parsed = decimal(value);
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 6,
  }).format(parsed.toNumber());
}

/** "20%", "5.5%", "0%" — a rate or a discount, padding trimmed. */
export function formatPercent(value: string | null | undefined, locale: string): string {
  if (value === null || value === undefined || value === "") return "";
  const parsed = decimal(value);
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  }).format(parsed.toNumber());
  return `${formatted}%`;
}

/** True when a percentage is present and not zero — i.e. worth printing. */
export function hasRate(value: string | null | undefined): boolean {
  if (value === null || value === undefined || value === "") return false;
  return !decimal(value).isZero();
}

/** "14 Apr 2026". Calendar dates are formatted in UTC so they never shift. */
export function formatDocumentDate(iso: string | null | undefined, locale: string): string {
  if (!iso) return "";
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/** Non-empty, trimmed lines only — the address blocks print no blank rows. */
export function compactLines(
  values: readonly (string | null | undefined)[],
): string[] {
  return values
    .map((value) => value?.trim() ?? "")
    .filter((value) => value !== "");
}

/** "Rowe Studio Ltd — Invoice INV-26-001", for the `<title>` and PDF metadata. */
export function documentFileTitle(
  businessName: string,
  typeLabel: string,
  number: string | null,
): string {
  const label = number ? `${typeLabel} ${number}` : `${typeLabel} (draft)`;
  const business = businessName.trim();
  return business === "" ? label : `${business} — ${label}`;
}

/** A filesystem-safe download name: "Invoice-INV-26-001.pdf". */
export function documentFilename(
  typeLabel: string,
  number: string | null,
  extension = "pdf",
): string {
  const stem = `${typeLabel}-${number ?? "draft"}`
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "");
  return `${stem === "" ? "document" : stem}.${extension}`;
}
