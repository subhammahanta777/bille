/**
 * Settings form contracts (§5). Pure zod — the forms are client components and
 * import the same shapes the actions validate against.
 */

import { z } from "zod";

import { DOCUMENT_TYPES, isDocumentType, type DocumentType } from "@/lib/documents/types";

import { isValidFiscalYearStart, MONTH_LABELS } from "./fiscal";

export interface SettingsFormState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
}

export const emptySettingsState: SettingsFormState = { status: "idle" };

const optionalText = (max: number) => z.string().trim().max(max).optional().default("");

export const businessDetailsSchema = z.object({
  businessName: z.string().trim().min(1, "Enter the business name.").max(200),
  legalName: optionalText(200),
  contactEmail: z
    .string()
    .trim()
    .max(320)
    .optional()
    .default("")
    .refine(
      (value) => value === "" || z.email().safeParse(value).success,
      "Enter a valid email address.",
    ),
  contactPhone: optionalText(60),
  website: optionalText(200),
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  city: optionalText(120),
  region: optionalText(120),
  postalCode: optionalText(30),
  country: optionalText(80),
  taxNumber: optionalText(60),
  companyRegistrationNumber: optionalText(60),
  additionalTaxIdentifier: optionalText(60),
});

export const paymentSettingsSchema = z.object({
  bankAccountName: optionalText(200),
  bankName: optionalText(200),
  bankAccountNumber: optionalText(60),
  bankSortCode: optionalText(30),
  bankIban: optionalText(60),
  bankBic: optionalText(30),
  bankAddress: optionalText(300),
  acceptsBankTransfer: z.boolean().default(false),
  acceptsCard: z.boolean().default(false),
  acceptsPaypal: z.boolean().default(false),
  acceptsCash: z.boolean().default(false),
  acceptsCheque: z.boolean().default(false),
  paypalEmail: optionalText(320).refine(
    (value) => value === "" || z.email().safeParse(value).success,
    "Enter the PayPal account's email address.",
  ),
  cardPaymentInstructions: optionalText(1000),
  paymentInstructions: optionalText(2000),
});

export const taxSettingsSchema = z
  .object({
    defaultTaxRatePercent: z
      .string()
      .trim()
      .regex(/^\d{1,3}(\.\d{1,4})?$/, "Enter a rate such as 20 or 5.5"),
    taxNote: optionalText(500),
    fiscalYearStartMonth: z.coerce.number().int().min(1).max(12),
    fiscalYearStartDay: z.coerce.number().int().min(1).max(31),
    /** One "label:percent" pair per line, e.g. "Standard:20". */
    taxRates: optionalText(2000),
  })
  /*
   * Month and day are valid on their own and still nonsense together — 31
   * February is two passing field validations and one impossible date. The
   * error is attached to the day, because that is the field the user changes to
   * fix it.
   */
  .superRefine((value, ctx) => {
    if (!isValidFiscalYearStart(value.fiscalYearStartMonth, value.fiscalYearStartDay)) {
      ctx.addIssue({
        code: "custom",
        path: ["fiscalYearStartDay"],
        message: `${MONTH_LABELS[value.fiscalYearStartMonth - 1] ?? "That month"} has no day ${value.fiscalYearStartDay}.`,
      });
    }
  });

export const documentDefaultsSchema = z.object({
  defaultCurrency: z.string().trim().regex(/^[A-Z]{3}$/, "Use a three-letter code, e.g. GBP"),
  defaultLocale: z.string().trim().min(2).max(20),
  timezone: z.string().trim().min(1).max(60),
  defaultPaymentTermsDays: z.coerce.number().int().min(0).max(365),
  defaultNotes: optionalText(2000),
  defaultFooterText: optionalText(2000),
});

export const numberingSchemeSchema = z.object({
  prefix: z.string().trim().min(1, "A prefix is required.").max(10),
  padding: z.coerce.number().int().min(1).max(10),
  reset: z.enum(["never", "yearly", "monthly"]),
  format: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .refine((value) => value.includes("{seq}"), "The format must contain {seq}."),
});

export const numberingSettingsSchema = z.object(
  Object.fromEntries(DOCUMENT_TYPES.map((type) => [type, numberingSchemeSchema])) as Record<
    DocumentType,
    typeof numberingSchemeSchema
  >,
);

/**
 * Setting where a sequence resumes (§8 — "Invoice numbering continuity should be
 * preserved so the new system continues the existing sequence without gaps or
 * duplicates").
 *
 * The user types the number they want *next*, not the last one they used, since
 * that is the figure they can read off the top of their next invoice. The
 * action converts it to the stored `last_value`.
 */
export const numberingStartSchema = z.object({
  documentType: z.custom<DocumentType>(isDocumentType, "Unknown document type."),
  nextValue: z.coerce
    .number({ error: "Enter the number the next document should carry." })
    .int("Whole numbers only.")
    .min(1, "The first number in a sequence is 1.")
    .max(9_999_999, "That is larger than any sequence this system issues."),
});

export type NumberingStartInput = z.infer<typeof numberingStartSchema>;

/** "Standard:20" per line → the JSONB shape the settings row stores. */
export function parseTaxRateLines(input: string): { label: string; percent: string }[] {
  return input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .map((line) => {
      const [label, percent] = line.split(":");
      return { label: (label ?? "").trim(), percent: (percent ?? "").trim() };
    })
    .filter((rate) => rate.label !== "" && /^\d{1,3}(\.\d{1,4})?$/.test(rate.percent));
}

/** The inverse, for rendering the textarea. */
export function formatTaxRateLines(
  rates: readonly { label: string; percent: string }[] | null | undefined,
): string {
  return (rates ?? []).map((rate) => `${rate.label}:${rate.percent}`).join("\n");
}

/* -------------------------------------------------------------------------- */
/* Themes (§5.1.2)                                                            */
/* -------------------------------------------------------------------------- */

const hexColor = (message: string) =>
  z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, message);

/**
 * The layout-template keys, in one place so the three schemas that validate the
 * field (theme, guest draft, document) cannot drift out of sync. `classic` must
 * stay first — it is the default every existing document resolves to.
 */
export const LAYOUT_TEMPLATE_KEYS = [
  "classic",
  "modern",
  "compact",
  "vintage",
  "genz",
  "legend",
  "service",
] as const;
export type LayoutTemplateKey = (typeof LAYOUT_TEMPLATE_KEYS)[number];

export const themeSchema = z.object({
  id: z.string().uuid().optional().or(z.literal("")),
  name: z.string().trim().min(1, "Give the theme a name.").max(120),
  description: optionalText(300),
  primaryColor: hexColor("Use a six-digit hex colour, e.g. #0066cc"),
  secondaryColor: hexColor("Use a six-digit hex colour."),
  textColor: hexColor("Use a six-digit hex colour."),
  mutedTextColor: hexColor("Use a six-digit hex colour."),
  backgroundColor: hexColor("Use a six-digit hex colour."),
  borderColor: hexColor("Use a six-digit hex colour."),
  tableHeaderBackgroundColor: hexColor("Use a six-digit hex colour."),
  tableHeaderTextColor: hexColor("Use a six-digit hex colour."),
  totalsHighlightColor: hexColor("Use a six-digit hex colour."),
  headingFontFamily: z.string().trim().min(1).max(200),
  bodyFontFamily: z.string().trim().min(1).max(200),
  baseFontSizePt: z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, "Enter a size in points."),
  headingFontSizePt: z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, "Enter a size in points."),
  layoutTemplateKey: z.enum(LAYOUT_TEMPLATE_KEYS),
  showLogo: z.boolean().default(true),
  showDeliveryDate: z.boolean().default(true),
  showDueDate: z.boolean().default(true),
  showDiscountColumn: z.boolean().default(true),
  showTaxColumn: z.boolean().default(true),
  showTaxBreakdown: z.boolean().default(true),
  showNotes: z.boolean().default(true),
  showPaymentInstructions: z.boolean().default(true),
  showBankDetails: z.boolean().default(true),
  showSignatureBlock: z.boolean().default(false),
  footerText: optionalText(1000),
  thankYouNote: optionalText(300),
  paymentTermsText: optionalText(500),
  legalDisclaimer: optionalText(1000),
});

export type ThemeInput = z.infer<typeof themeSchema>;

export const LAYOUT_TEMPLATES = [
  { value: "classic", label: "Classic — logo left, totals right" },
  { value: "modern", label: "Modern — wide header band" },
  { value: "compact", label: "Compact — dense, fits more lines" },
  { value: "vintage", label: "Vintage — serif, bordered ledger" },
  { value: "genz", label: "GenZ — bold brand-colour header" },
  { value: "legend", label: "Legend — heavy header, big totals" },
  { value: "service", label: "Service — clean and minimal" },
] as const;
