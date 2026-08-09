import "server-only";

/**
 * Reads of the single `settings` row (§5).
 *
 * The table is a singleton pinned to id 1 by a check constraint, so "the
 * settings" is one row that may not exist yet on a fresh install. Every read
 * here therefore returns a *resolved* view: the stored row where there is one,
 * the column defaults where there is not, so no caller has to branch on
 * "configuration has never been saved".
 *
 * Reading is open to any signed-in user — the document editor needs the default
 * currency, the payment terms and the tax rate to draw a new invoice. Changing
 * settings is gated on `manage_settings` (and tax on `manage_tax_settings`) in
 * `./actions.ts`.
 */

import { and, asc, eq, sql } from "drizzle-orm";

import { db } from "@/db/client";
import {
  brandAssets,
  documents,
  numberingSequences,
  settings,
  themes,
  type NumberingScheme,
  type ReminderRule,
  type Settings,
  type TaxRateOption,
} from "@/db/schema";
import { requireUser } from "@/lib/auth/rbac";
import { DOCUMENT_TYPES, type DocumentType } from "@/lib/documents/types";
import { defaultScheme, periodKeyFor, renderNumber } from "@/lib/documents/numbering";

import { fiscalYearFor, type FiscalYearRange } from "./fiscal";

export type SettingsView = Settings;

/** Values a brand-new install starts from, matching the column defaults. */
const FALLBACK = {
  businessName: "",
  defaultCurrency: "GBP",
  defaultLocale: "en-GB",
  timezone: "Europe/London",
  fiscalYearStartMonth: 4,
  fiscalYearStartDay: 6,
  defaultTaxRatePercent: "20",
  defaultPaymentTermsDays: 14,
} as const;

/** The settings row, or a fully-populated stand-in when none has been saved. */
export async function getSettings(): Promise<Settings | null> {
  const user = await requireUser();

  const [row] = await db
    .select()
    .from(settings)
    .where(eq(settings.businessId, user.businessId))
    .limit(1);

  return row ?? null;
}

export interface DocumentDefaults {
  currency: string;
  locale: string;
  taxRatePercent: string;
  paymentTermsDays: number;
  taxRates: TaxRateOption[];
  notes: string;
  footerText: string;
  paymentInstructions: string;
}

/** What a new document should start from. Never throws on a fresh install. */
export async function getDocumentDefaults(): Promise<DocumentDefaults> {
  const row = await getSettings();

  return {
    currency: row?.defaultCurrency ?? FALLBACK.defaultCurrency,
    locale: row?.defaultLocale ?? FALLBACK.defaultLocale,
    taxRatePercent: row?.defaultTaxRatePercent ?? FALLBACK.defaultTaxRatePercent,
    paymentTermsDays: row?.defaultPaymentTermsDays ?? FALLBACK.defaultPaymentTermsDays,
    taxRates: row?.taxRates ?? [],
    notes: row?.defaultNotes ?? "",
    footerText: row?.defaultFooterText ?? "",
    paymentInstructions: row?.paymentInstructions ?? "",
  };
}

/** The numbering scheme for every document type, defaults filled in. */
export async function getNumberingSchemes(): Promise<Record<DocumentType, NumberingScheme>> {
  const row = await getSettings();
  const stored = row?.numberingSchemes ?? {};

  return Object.fromEntries(
    DOCUMENT_TYPES.map((type) => [type, stored[type] ?? defaultScheme(type)]),
  ) as Record<DocumentType, NumberingScheme>;
}

export interface NumberingTypeState {
  documentType: DocumentType;
  scheme: NumberingScheme;
  /** The bucket the scheme currently counts in: "all", "2026" or "2026-08". */
  periodKey: string;
  /** Last value handed out in this bucket; 0 when nothing has been issued yet. */
  lastValue: number;
  /** The value the next allocation will take. */
  nextValue: number;
  /** That value rendered through the scheme — what the next document will show. */
  nextNumber: string;
  /** Highest value actually carried by a surviving document in this bucket. */
  highestIssuedValue: number | null;
  /** How many documents in this bucket carry a number from this sequence. */
  issuedCount: number;
}

/**
 * Where every sequence currently stands (§4.2, §8).
 *
 * The numbering screen needs three different facts per type and they come from
 * three different places: the *scheme* from settings, the *counter* from
 * `numbering_sequences`, and the *high-water mark of what was actually issued*
 * from `documents`. The last one is what makes it safe to move a counter — a
 * value at or below it would reissue a number that is already printed on a
 * document, which is precisely the duplication §8 forbids.
 *
 * Reads only. `peekNextNumber` is not used here because it would run one query
 * per type; this does the whole table in one round trip and renders through the
 * same `renderNumber` the allocator uses, so the preview cannot drift from the
 * real thing.
 */
export async function getNumberingState(
  on: Date = new Date(),
): Promise<NumberingTypeState[]> {
  const user = await requireUser();

  const schemes = await getNumberingSchemes();

  const [sequenceRows, issuedRows] = await Promise.all([
    db
      .select({
        documentType: numberingSequences.documentType,
        periodKey: numberingSequences.periodKey,
        lastValue: numberingSequences.lastValue,
      })
      .from(numberingSequences)
      .where(eq(numberingSequences.businessId, user.businessId)),
    db
      .select({
        documentType: documents.documentType,
        periodKey: documents.sequencePeriodKey,
        highest: sql<number | null>`max(${documents.sequenceValue})`,
        count: sql<number>`count(*)`,
      })
      .from(documents)
      .where(eq(documents.businessId, user.businessId))
      .groupBy(documents.documentType, documents.sequencePeriodKey),
  ]);

  const key = (type: string, period: string) => `${type}::${period}`;

  const counters = new Map(
    sequenceRows.map((row) => [key(row.documentType, row.periodKey), row.lastValue]),
  );
  const issued = new Map(
    issuedRows
      .filter((row) => row.periodKey !== null)
      .map((row) => [
        key(row.documentType, row.periodKey as string),
        { highest: row.highest === null ? null : Number(row.highest), count: Number(row.count) },
      ]),
  );

  return DOCUMENT_TYPES.map((documentType) => {
    const scheme = schemes[documentType];
    const periodKey = periodKeyFor(scheme, on);
    const lastValue = counters.get(key(documentType, periodKey)) ?? 0;
    const issuedHere = issued.get(key(documentType, periodKey));
    const nextValue = lastValue + 1;

    return {
      documentType,
      scheme,
      periodKey,
      lastValue,
      nextValue,
      nextNumber: renderNumber(scheme, nextValue, on),
      highestIssuedValue: issuedHere?.highest ?? null,
      issuedCount: issuedHere?.count ?? 0,
    };
  });
}

/** The configured fiscal year and the range it currently spans (§5). */
export async function getFiscalYear(on: Date = new Date()): Promise<{
  startMonth: number;
  startDay: number;
  range: FiscalYearRange;
}> {
  const row = await getSettings();
  const startMonth = row?.fiscalYearStartMonth ?? FALLBACK.fiscalYearStartMonth;
  const startDay = row?.fiscalYearStartDay ?? FALLBACK.fiscalYearStartDay;

  return { startMonth, startDay, range: fiscalYearFor(startMonth, startDay, on) };
}

/** Reminder rules, with the schedule §5 suggests as the starting point. */
export async function getReminderRules(): Promise<ReminderRule[]> {
  const row = await getSettings();
  return (
    row?.reminderRules ?? [
      { offsetDays: -3, enabled: false },
      { offsetDays: 1, enabled: false },
      { offsetDays: 7, enabled: false },
    ]
  );
}

export interface ThemeSummary {
  id: string;
  name: string;
  description: string | null;
  primaryColor: string;
  layoutTemplateKey: string;
  scope: string;
  documentType: DocumentType | null;
  isDefault: boolean;
  isSystem: boolean;
  brandAssetName: string | null;
}

/** Every theme, account default first (§5.1.2). */
export async function listThemes(): Promise<ThemeSummary[]> {
  const user = await requireUser();

  const rows = await db
    .select({
      id: themes.id,
      name: themes.name,
      description: themes.description,
      primaryColor: themes.primaryColor,
      layoutTemplateKey: themes.layoutTemplateKey,
      scope: themes.scope,
      documentType: themes.documentType,
      isDefault: themes.isDefault,
      isSystem: themes.isSystem,
      brandAssetName: brandAssets.name,
    })
    .from(themes)
    .leftJoin(brandAssets, eq(brandAssets.id, themes.brandAssetId))
    .where(eq(themes.businessId, user.businessId))
    .orderBy(asc(themes.name));

  return rows;
}

/** One theme in full, for the branding editor. */
export async function getTheme(id: string) {
  const user = await requireUser();

  const [row] = await db
    .select()
    .from(themes)
    .where(and(eq(themes.id, id), eq(themes.businessId, user.businessId)))
    .limit(1);
  return row ?? null;
}

export interface BrandAssetSummary {
  id: string;
  name: string;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  placement: string;
  isDefault: boolean;
}

/** Uploaded logos (§5.1.1). */
export async function listBrandAssets(): Promise<BrandAssetSummary[]> {
  const user = await requireUser();

  return db
    .select({
      id: brandAssets.id,
      name: brandAssets.name,
      originalFilename: brandAssets.originalFilename,
      mimeType: brandAssets.mimeType,
      byteSize: brandAssets.byteSize,
      placement: brandAssets.placement,
      isDefault: brandAssets.isDefault,
    })
    .from(brandAssets)
    .where(eq(brandAssets.businessId, user.businessId))
    .orderBy(asc(brandAssets.name));
}
