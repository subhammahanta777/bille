"use server";

/**
 * Settings mutations (§5).
 *
 * The permissions are split the way the spec splits them: general configuration
 * is `manage_settings`, bank and payment configuration is
 * `manage_payment_settings`, tax and fiscal year are `manage_tax_settings`, and
 * themes are `manage_branding`. §3 gives the example of "a team member who can
 * create documents but not change tax or payment settings", and the permission
 * matrix makes those two ungrantable to a team member at all — so this file
 * simply asks for the right one and lets `rbac.ts` answer.
 *
 * The `settings` table is a singleton pinned to id 1 by a check constraint, so
 * every write is an upsert on that id: a fresh install has no row and the first
 * save creates it.
 */

import { refresh } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db/client";
import {
  documents,
  numberingSequences,
  settings,
  themes,
  type NumberingScheme,
} from "@/db/schema";
import { isAuthorizationError, requirePermission } from "@/lib/auth";
import { diff, record as recordAudit } from "@/lib/audit/log";
import { periodKeyFor, renderNumber, schemeFor } from "@/lib/documents/numbering";
import {
  DOCUMENT_TYPES,
  DOCUMENT_TYPE_META,
  isDocumentType,
  type DocumentType,
} from "@/lib/documents/types";

import {
  requireBusinessSettingsManagement,
  requireDocumentDefaultsManagement,
  requireNumberingManagement,
  requirePaymentSettingsManagement,
  requireTaxSettingsManagement,
} from "./access";
import {
  businessDetailsSchema,
  documentDefaultsSchema,
  numberingSchemeSchema,
  numberingStartSchema,
  parseTaxRateLines,
  paymentSettingsSchema,
  taxSettingsSchema,
  themeSchema,
  type SettingsFormState,
} from "./schema";

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function checked(formData: FormData, name: string): boolean {
  return formData.get(name) === "on" || formData.get(name) === "true";
}

function fieldErrorsFrom(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (!(key in errors)) errors[key] = issue.message;
  }
  return errors;
}

/** Upsert the per-business row and audit exactly what moved. */
async function writeSettings(
  businessId: string,
  values: Record<string, unknown>,
  summary: string,
): Promise<void> {
  const [existing] = await db
    .select()
    .from(settings)
    .where(eq(settings.businessId, businessId))
    .limit(1);

  await db
    .insert(settings)
    .values({ businessId, ...values })
    .onConflictDoUpdate({
      target: settings.businessId,
      set: { ...values, updatedAt: new Date() },
    });

  const changes = existing ? diff(existing, values) : null;

  await recordAudit({
    entityType: "settings",
    entityId: businessId,
    action: existing ? "updated" : "created",
    summary,
    before: changes?.before ?? null,
    after: changes?.after ?? null,
  });

  refresh();
}

/* -------------------------------------------------------------------------- */
/* Business details                                                           */
/* -------------------------------------------------------------------------- */

export async function saveBusinessDetailsAction(
  _previous: SettingsFormState,
  formData: FormData,
): Promise<SettingsFormState> {
  let actor;
  try {
    actor = await requireBusinessSettingsManagement();
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const parsed = businessDetailsSchema.safeParse({
    businessName: text(formData, "businessName"),
    legalName: text(formData, "legalName"),
    contactEmail: text(formData, "contactEmail"),
    contactPhone: text(formData, "contactPhone"),
    website: text(formData, "website"),
    addressLine1: text(formData, "addressLine1"),
    addressLine2: text(formData, "addressLine2"),
    city: text(formData, "city"),
    region: text(formData, "region"),
    postalCode: text(formData, "postalCode"),
    country: text(formData, "country"),
    taxNumber: text(formData, "taxNumber"),
    companyRegistrationNumber: text(formData, "companyRegistrationNumber"),
    additionalTaxIdentifier: text(formData, "additionalTaxIdentifier"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  // Empty strings are stored as null so a blank field is genuinely absent from
  // the document rather than printing as an empty line.
  const values = Object.fromEntries(
    Object.entries(parsed.data).map(([key, value]) => [
      key,
      key === "businessName" ? value : value === "" ? null : value,
    ]),
  );

  await writeSettings(actor.businessId, values, "Business details updated.");
  return { status: "success", message: "Business details saved." };
}

/* -------------------------------------------------------------------------- */
/* Payment options                                                            */
/* -------------------------------------------------------------------------- */

export async function savePaymentSettingsAction(
  _previous: SettingsFormState,
  formData: FormData,
): Promise<SettingsFormState> {
  let actor;
  try {
    actor = await requirePaymentSettingsManagement();
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const parsed = paymentSettingsSchema.safeParse({
    bankAccountName: text(formData, "bankAccountName"),
    bankName: text(formData, "bankName"),
    bankAccountNumber: text(formData, "bankAccountNumber"),
    bankSortCode: text(formData, "bankSortCode"),
    bankIban: text(formData, "bankIban"),
    bankBic: text(formData, "bankBic"),
    bankAddress: text(formData, "bankAddress"),
    acceptsBankTransfer: checked(formData, "acceptsBankTransfer"),
    acceptsCard: checked(formData, "acceptsCard"),
    acceptsPaypal: checked(formData, "acceptsPaypal"),
    acceptsCash: checked(formData, "acceptsCash"),
    acceptsCheque: checked(formData, "acceptsCheque"),
    paypalEmail: text(formData, "paypalEmail"),
    cardPaymentInstructions: text(formData, "cardPaymentInstructions"),
    paymentInstructions: text(formData, "paymentInstructions"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  const values = Object.fromEntries(
    Object.entries(parsed.data).map(([key, value]) => [
      key,
      typeof value === "boolean" ? value : value === "" ? null : value,
    ]),
  );

  await writeSettings(actor.businessId, values, "Payment options updated.");
  return { status: "success", message: "Payment options saved." };
}

/* -------------------------------------------------------------------------- */
/* Tax                                                                        */
/* -------------------------------------------------------------------------- */

export async function saveTaxSettingsAction(
  _previous: SettingsFormState,
  formData: FormData,
): Promise<SettingsFormState> {
  let actor;
  try {
    actor = await requireTaxSettingsManagement();
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const parsed = taxSettingsSchema.safeParse({
    defaultTaxRatePercent: text(formData, "defaultTaxRatePercent"),
    taxNote: text(formData, "taxNote"),
    fiscalYearStartMonth: text(formData, "fiscalYearStartMonth"),
    fiscalYearStartDay: text(formData, "fiscalYearStartDay"),
    taxRates: text(formData, "taxRates"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  await writeSettings(
    actor.businessId,
    {
      defaultTaxRatePercent: parsed.data.defaultTaxRatePercent,
      taxNote: parsed.data.taxNote === "" ? null : parsed.data.taxNote,
      fiscalYearStartMonth: parsed.data.fiscalYearStartMonth,
      fiscalYearStartDay: parsed.data.fiscalYearStartDay,
      taxRates: parseTaxRateLines(parsed.data.taxRates),
    },
    "Tax settings updated.",
  );

  return { status: "success", message: "Tax settings saved." };
}

/* -------------------------------------------------------------------------- */
/* Document defaults and numbering                                            */
/* -------------------------------------------------------------------------- */

export async function saveDocumentDefaultsAction(
  _previous: SettingsFormState,
  formData: FormData,
): Promise<SettingsFormState> {
  let actor;
  try {
    actor = await requireDocumentDefaultsManagement();
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const parsed = documentDefaultsSchema.safeParse({
    defaultCurrency: text(formData, "defaultCurrency").toUpperCase(),
    defaultLocale: text(formData, "defaultLocale"),
    timezone: text(formData, "timezone"),
    defaultPaymentTermsDays: text(formData, "defaultPaymentTermsDays"),
    defaultNotes: text(formData, "defaultNotes"),
    defaultFooterText: text(formData, "defaultFooterText"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  await writeSettings(
    actor.businessId,
    {
      defaultCurrency: parsed.data.defaultCurrency,
      defaultLocale: parsed.data.defaultLocale,
      timezone: parsed.data.timezone,
      defaultPaymentTermsDays: parsed.data.defaultPaymentTermsDays,
      defaultNotes: parsed.data.defaultNotes === "" ? null : parsed.data.defaultNotes,
      defaultFooterText:
        parsed.data.defaultFooterText === "" ? null : parsed.data.defaultFooterText,
    },
    "Document defaults updated.",
  );

  return { status: "success", message: "Document defaults saved." };
}

/**
 * Numbering schemes, one per document type (§4.2's "configurable scheme").
 *
 * Changing a scheme never renumbers what has already been issued — the existing
 * numbers stay exactly as they were printed, and the next allocation follows the
 * new rule. That is what §8's continuity requirement means in practice.
 */
export async function saveNumberingAction(
  _previous: SettingsFormState,
  formData: FormData,
): Promise<SettingsFormState> {
  let actor;
  try {
    actor = await requireNumberingManagement();
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const schemes: Record<string, NumberingScheme> = {};
  const fieldErrors: Record<string, string> = {};

  for (const type of DOCUMENT_TYPES) {
    const parsed = numberingSchemeSchema.safeParse({
      prefix: text(formData, `${type}.prefix`),
      padding: text(formData, `${type}.padding`),
      reset: text(formData, `${type}.reset`),
      format: text(formData, `${type}.format`),
    });

    if (!parsed.success) {
      for (const [key, message] of Object.entries(fieldErrorsFrom(parsed.error))) {
        fieldErrors[`${type}.${key}`] = message;
      }
      continue;
    }

    schemes[type] = parsed.data;
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors };
  }

  await writeSettings(actor.businessId, { numberingSchemes: schemes }, "Numbering schemes updated.");
  return { status: "success", message: "Numbering saved." };
}

/**
 * Set where a sequence resumes (§8 — "Invoice numbering continuity should be
 * preserved so the new system continues the existing sequence without gaps or
 * duplicates").
 *
 * Migrating from Billdu means the last invoice issued there was, say, INV-26-041
 * and the first one issued here must be 042. The owner types 42; this writes
 * `last_value = 41` into the counter row that `allocateNumber` increments, so
 * the very next allocation returns 42 through the normal atomic path. Nothing
 * here allocates or renders a number for a document — it only moves the counter.
 *
 * The one thing it refuses is moving the counter *back* onto ground that has
 * already been covered. If a document in this period bucket carries sequence
 * value 41, then 41 is spoken for, and setting "next" to 41 or lower would hand
 * the same number to a second document — a duplicate, which is exactly what §8
 * forbids. Gaps are allowed: skipping ahead is a legitimate migration move, and
 * the reason the check is `<=` the highest *issued* value rather than the
 * counter is that a counter can legitimately be ahead of reality when drafts
 * were deleted.
 */
export async function saveNumberingStartAction(
  _previous: SettingsFormState,
  formData: FormData,
): Promise<SettingsFormState> {
  let actor;
  try {
    actor = await requireNumberingManagement();
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const parsed = numberingStartSchema.safeParse({
    documentType: text(formData, "documentType"),
    nextValue: text(formData, "nextValue"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  const { documentType, nextValue } = parsed.data;
  const scheme = await schemeFor(documentType, actor.businessId);
  const periodKey = periodKeyFor(scheme);
  const label = DOCUMENT_TYPE_META[documentType].label.toLowerCase();

  const [issued] = await db
    .select({ highest: sql<number | null>`max(${documents.sequenceValue})` })
    .from(documents)
    .where(
      and(
        eq(documents.businessId, actor.businessId),
        eq(documents.documentType, documentType),
        eq(documents.sequencePeriodKey, periodKey),
      ),
    );

  const highest = issued?.highest === null || issued?.highest === undefined
    ? null
    : Number(issued.highest);

  if (highest !== null && nextValue <= highest) {
    return {
      status: "error",
      message: `A ${label} in this period already uses ${highest}. Start at ${highest + 1} or higher so no number is issued twice.`,
      fieldErrors: { nextValue: `Must be greater than ${highest}.` },
    };
  }

  const [existing] = await db
    .select({ lastValue: numberingSequences.lastValue })
    .from(numberingSequences)
    .where(
      and(
        eq(numberingSequences.businessId, actor.businessId),
        eq(numberingSequences.documentType, documentType),
        eq(numberingSequences.periodKey, periodKey),
      ),
    )
    .limit(1);

  const lastValue = nextValue - 1;

  await db
    .insert(numberingSequences)
    .values({ businessId: actor.businessId, documentType, periodKey, lastValue })
    .onConflictDoUpdate({
      target: [
        numberingSequences.businessId,
        numberingSequences.documentType,
        numberingSequences.periodKey,
      ],
      set: { lastValue, updatedAt: new Date() },
    });

  const preview = renderNumber(scheme, nextValue);

  await recordAudit({
    entityType: "numbering_sequences",
    entityId: `${documentType}:${periodKey}`,
    action: existing ? "updated" : "created",
    summary: `Next ${label} number set to ${preview}.`,
    before: existing ? { lastValue: existing.lastValue } : null,
    after: { lastValue },
  });

  refresh();

  return { status: "success", message: `The next ${label} will be ${preview}.` };
}

/* -------------------------------------------------------------------------- */
/* Themes (§5.1.2)                                                            */
/* -------------------------------------------------------------------------- */

export async function saveThemeAction(
  _previous: SettingsFormState,
  formData: FormData,
): Promise<SettingsFormState> {
  let actor;
  try {
    actor = await requirePermission("manage_branding");
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const parsed = themeSchema.safeParse({
    id: text(formData, "id"),
    name: text(formData, "name"),
    description: text(formData, "description"),
    primaryColor: text(formData, "primaryColor"),
    secondaryColor: text(formData, "secondaryColor"),
    textColor: text(formData, "textColor"),
    mutedTextColor: text(formData, "mutedTextColor"),
    backgroundColor: text(formData, "backgroundColor"),
    borderColor: text(formData, "borderColor"),
    tableHeaderBackgroundColor: text(formData, "tableHeaderBackgroundColor"),
    tableHeaderTextColor: text(formData, "tableHeaderTextColor"),
    totalsHighlightColor: text(formData, "totalsHighlightColor"),
    headingFontFamily: text(formData, "headingFontFamily"),
    bodyFontFamily: text(formData, "bodyFontFamily"),
    baseFontSizePt: text(formData, "baseFontSizePt"),
    headingFontSizePt: text(formData, "headingFontSizePt"),
    layoutTemplateKey: text(formData, "layoutTemplateKey"),
    showLogo: checked(formData, "showLogo"),
    showDeliveryDate: checked(formData, "showDeliveryDate"),
    showDueDate: checked(formData, "showDueDate"),
    showDiscountColumn: checked(formData, "showDiscountColumn"),
    showTaxColumn: checked(formData, "showTaxColumn"),
    showTaxBreakdown: checked(formData, "showTaxBreakdown"),
    showNotes: checked(formData, "showNotes"),
    showPaymentInstructions: checked(formData, "showPaymentInstructions"),
    showBankDetails: checked(formData, "showBankDetails"),
    showSignatureBlock: checked(formData, "showSignatureBlock"),
    footerText: text(formData, "footerText"),
    thankYouNote: text(formData, "thankYouNote"),
    paymentTermsText: text(formData, "paymentTermsText"),
    legalDisclaimer: text(formData, "legalDisclaimer"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  const { id, ...rest } = parsed.data;
  const values = {
    ...rest,
    description: rest.description === "" ? null : rest.description,
    footerText: rest.footerText === "" ? null : rest.footerText,
    thankYouNote: rest.thankYouNote === "" ? null : rest.thankYouNote,
    paymentTermsText: rest.paymentTermsText === "" ? null : rest.paymentTermsText,
    legalDisclaimer: rest.legalDisclaimer === "" ? null : rest.legalDisclaimer,
    updatedAt: new Date(),
  };

  if (id) {
    await db
      .update(themes)
      .set(values)
      .where(and(eq(themes.id, id), eq(themes.businessId, actor.businessId)));
    await recordAudit({
      entityType: "themes",
      entityId: id,
      action: "updated",
      summary: `Theme "${rest.name}" updated.`,
    });
  } else {
    const [created] = await db
      .insert(themes)
      .values({ ...values, businessId: actor.businessId, scope: "account", isDefault: false })
      .returning({ id: themes.id });
    await recordAudit({
      entityType: "themes",
      entityId: created?.id ?? null,
      action: "created",
      summary: `Theme "${rest.name}" created.`,
    });
  }

  refresh();
  return { status: "success", message: "Theme saved." };
}

/**
 * Make one theme the account default (§5.1.2 — "Users should be able to select a
 * theme as the default").
 *
 * The unique index `themes_single_account_default` allows exactly one row with
 * `is_default` true at account scope, so the demotion and the promotion have to
 * happen in one transaction or the second statement collides with the first.
 */
export async function setDefaultThemeAction(themeId: string): Promise<void> {
  const actor = await requirePermission("manage_branding");

  await db.transaction(async (tx) => {
    await tx
      .update(themes)
      .set({ isDefault: false, updatedAt: new Date() })
      .where(and(eq(themes.scope, "account"), eq(themes.businessId, actor.businessId)));

    await tx
      .update(themes)
      .set({ isDefault: true, scope: "account", updatedAt: new Date() })
      .where(and(eq(themes.id, themeId), eq(themes.businessId, actor.businessId)));

    await tx
      .insert(settings)
      .values({ businessId: actor.businessId, defaultThemeId: themeId })
      .onConflictDoUpdate({
        target: settings.businessId,
        set: { defaultThemeId: themeId, updatedAt: new Date() },
      });
  });

  await recordAudit({
    entityType: "themes",
    entityId: themeId,
    action: "updated",
    summary: "Set as the account default theme.",
  });

  refresh();
}

/** Delete a theme. Built-in themes are copied, never removed (§5.1.2). */
export async function deleteThemeAction(themeId: string): Promise<void> {
  const actor = await requirePermission("manage_branding");

  const [theme] = await db
    .select()
    .from(themes)
    .where(and(eq(themes.id, themeId), eq(themes.businessId, actor.businessId)))
    .limit(1);
  if (!theme) return;

  if (theme.isSystem) {
    throw new Error("Built-in themes cannot be deleted. Duplicate it and edit the copy instead.");
  }
  if (theme.isDefault) {
    throw new Error("Choose another default theme before deleting this one.");
  }

  await db
    .delete(themes)
    .where(and(eq(themes.id, themeId), eq(themes.businessId, actor.businessId)));

  await recordAudit({
    entityType: "themes",
    entityId: themeId,
    action: "deleted",
    summary: `Theme "${theme.name}" deleted.`,
  });

  refresh();
}

/** Copy a theme, so a system theme can be used as a starting point. */
export async function duplicateThemeAction(themeId: string): Promise<void> {
  const actor = await requirePermission("manage_branding");

  const [theme] = await db
    .select()
    .from(themes)
    .where(and(eq(themes.id, themeId), eq(themes.businessId, actor.businessId)))
    .limit(1);
  if (!theme) return;

  /*
   * The copy takes every styling column and none of the identity ones: a new
   * row needs its own id and timestamps, and a duplicate must never inherit
   * `isDefault` or `isSystem` — the partial unique indexes on `themes` allow
   * exactly one account default, and a "system" copy could not be deleted.
   */
  const { id, createdAt, updatedAt, ...styling } = theme;
  void id;
  void createdAt;
  void updatedAt;

  const [created] = await db
    .insert(themes)
    .values({
      ...styling,
      name: `${theme.name} copy`,
      isDefault: false,
      isSystem: false,
      scope: "account",
      documentType: null,
    })
    .returning({ id: themes.id });

  await recordAudit({
    entityType: "themes",
    entityId: created?.id ?? null,
    action: "created",
    summary: `Copied from "${theme.name}".`,
  });

  refresh();
}

/** Scope a theme to one document type, or back to the account (§5.1.3). */
export async function setThemeScopeAction(
  themeId: string,
  documentType: string,
): Promise<void> {
  const actor = await requirePermission("manage_branding");

  const scoped = isDocumentType(documentType);

  await db
    .update(themes)
    .set({
      scope: scoped ? "document_type" : "account",
      documentType: scoped ? (documentType as DocumentType) : null,
      // A type-scoped theme cannot also be the account default; the partial
      // unique indexes on `themes` enforce that, so clear it here rather than
      // letting the insert fail with a constraint name.
      isDefault: false,
      updatedAt: new Date(),
    })
    .where(and(eq(themes.id, themeId), eq(themes.businessId, actor.businessId)));

  refresh();
}
