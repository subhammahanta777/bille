/**
 * Theme resolution (§5.1.2, §5.1.3).
 *
 * A document's branding is the *first* of these that exists:
 *
 *   1. the theme the document points at directly,
 *   2. the default theme for that document type (`scope = 'document_type'`),
 *   3. the account default (`scope = 'account'`, or `settings.default_theme_id`),
 *   4. the built-in fallback below.
 *
 * Step 4 is what makes "render identically everywhere" achievable on a fresh
 * install: there is always a complete theme, so no renderer ever has to invent
 * a colour. {@link DEFAULT_RENDER_THEME} is the design system's own palette —
 * Action Blue as the single accent, ink on white, hairline rules — so an
 * unbranded document still looks like the product it came from.
 *
 * Pure by design: this module takes a *row shape*, not a database handle, so
 * the branding editor's live preview, the PDF route and the unit tests all
 * resolve themes the same way. `src/lib/render/view.ts` does the reading.
 */

import type { DocumentType, LogoPlacement, ThemeLabelOverrides } from "@/db/schema";
import { DOCUMENT_TYPES, DOCUMENT_TYPE_META } from "@/lib/documents/types";

import type {
  RenderTheme,
  RenderThemeLabelKey,
  RenderThemeLabels,
  RenderThemePage,
} from "./types";

/* -------------------------------------------------------------------------- */
/* Defaults                                                                   */
/* -------------------------------------------------------------------------- */

export const DEFAULT_LABELS: RenderThemeLabels = {
  from: "From",
  billedTo: "Billed to",
  deliverTo: "Deliver to",
  number: "Number",
  issueDate: "Issue date",
  deliveryDate: "Delivery date",
  dueDate: "Due date",
  reference: "Reference",
  lineNumber: "#",
  description: "Description",
  quantity: "Qty",
  unit: "Unit",
  unitPrice: "Unit price",
  discount: "Disc.",
  taxRate: "Tax",
  lineTotal: "Amount",
  subtotal: "Subtotal",
  discountTotal: "Discount",
  net: "Net",
  tax: "Tax",
  taxBreakdown: "Tax breakdown",
  total: "Total",
  deposit: "Deposit requested",
  balanceAfterDeposit: "Balance after deposit",
  amountPaid: "Paid",
  balanceDue: "Balance due",
  notes: "Notes",
  paymentInstructions: "Payment instructions",
  bankDetails: "Bank details",
  accountName: "Account name",
  bankName: "Bank",
  accountNumber: "Account number",
  sortCode: "Sort code",
  iban: "IBAN",
  bic: "BIC",
  paymentMethods: "Accepted payment methods",
  signature: "Signature",
  signatureName: "Name",
  signatureDate: "Date",
  taxNumber: "VAT number",
  registrationNumber: "Company number",
  page: "Page",
  continued: "continued",
};

const LABEL_KEYS = Object.keys(DEFAULT_LABELS) as RenderThemeLabelKey[];

export const DEFAULT_PAGE: RenderThemePage = {
  size: "A4",
  marginTopMm: 16,
  marginRightMm: 14,
  marginBottomMm: 16,
  marginLeftMm: 14,
};

/**
 * The fallback theme: the design system's own tokens, transcribed.
 *
 * These hexes are the *document* palette, not markup — a PDF has no Tailwind
 * and a theme's whole purpose is to be a data-driven colour set. They match
 * `src/app/globals.css` so an unthemed document and the application chrome are
 * visibly the same product.
 */
export const DEFAULT_RENDER_THEME: RenderTheme = {
  id: null,
  name: "Finvoyce Default",
  layoutTemplateKey: "classic",
  colors: {
    primary: "#0066cc",
    secondary: "#f5f5f7",
    text: "#1d1d1f",
    mutedText: "#7a7a7a",
    background: "#ffffff",
    border: "#e0e0e0",
    tableHeaderBackground: "#f5f5f7",
    tableHeaderText: "#1d1d1f",
    totalsHighlight: "#f5f5f7",
  },
  fonts: {
    /*
     * "SF Pro" and "-apple-system" only exist on macOS; "system-ui" is a CSS
     * meta-keyword, not a real family name. All three are meaningless to the
     * Linux/Chromium container that renders the actual PDF/print/email output
     * (src/lib/render/render.ts), which falls through to the plain
     * "sans-serif" generic — and this container's fontconfig has no working
     * generic-family alias (verified: `fc-match sans-serif` resolves to
     * Liberation Mono, not Liberation Sans), so every document rendered
     * server-side came out in a monospace font. "Liberation Sans"/"Liberation
     * Serif" are the actual installed families (see Dockerfile's
     * fonts-liberation) and resolve correctly by exact name — listed before
     * the generic fallback so macOS's in-app preview still prefers real SF
     * Pro first, and the server-rendered document gets a real sans-serif
     * instead of falling through to the broken generic alias.
     */
    heading: "SF Pro Display, Helvetica Neue, Arial, Liberation Sans, system-ui, -apple-system, sans-serif",
    body: "SF Pro Text, Helvetica Neue, Arial, Liberation Sans, system-ui, -apple-system, sans-serif",
    baseSizePt: 10,
    headingSizePt: 22,
    lineHeight: 1.45,
  },
  logo: { placement: "header_left", widthPt: 120 },
  show: {
    logo: true,
    deliveryDate: true,
    dueDate: true,
    unitColumn: true,
    quantityColumn: true,
    discountColumn: true,
    taxColumn: true,
    lineNumbers: false,
    taxBreakdown: true,
    depositRow: true,
    notes: true,
    paymentInstructions: true,
    bankDetails: true,
    clientTaxNumber: true,
    signatureBlock: false,
    pageNumbers: true,
  },
  labels: DEFAULT_LABELS,
  titles: Object.fromEntries(
    DOCUMENT_TYPES.map((type) => [type, DOCUMENT_TYPE_META[type].label]),
  ) as Record<DocumentType, string>,
  footer: { text: null, thankYou: null, paymentTerms: null, legalDisclaimer: null },
  page: DEFAULT_PAGE,
};

/* -------------------------------------------------------------------------- */
/* Resolution                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * The subset of a `themes` row this module reads.
 *
 * Structurally typed rather than `typeof themes.$inferSelect` so a live preview
 * can resolve a theme the user is still editing and has not saved.
 */
export interface ThemeRowLike {
  id?: string | null;
  name?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  textColor?: string | null;
  mutedTextColor?: string | null;
  backgroundColor?: string | null;
  borderColor?: string | null;
  tableHeaderBackgroundColor?: string | null;
  tableHeaderTextColor?: string | null;
  totalsHighlightColor?: string | null;
  headingFontFamily?: string | null;
  bodyFontFamily?: string | null;
  baseFontSizePt?: string | number | null;
  headingFontSizePt?: string | number | null;
  lineHeight?: string | number | null;
  layoutTemplateKey?: string | null;
  logoPlacement?: LogoPlacement | null;
  showLogo?: boolean | null;
  showDeliveryDate?: boolean | null;
  showDueDate?: boolean | null;
  showUnitColumn?: boolean | null;
  showQuantityColumn?: boolean | null;
  showDiscountColumn?: boolean | null;
  showTaxColumn?: boolean | null;
  showLineNumbers?: boolean | null;
  showTaxBreakdown?: boolean | null;
  showDepositRow?: boolean | null;
  showNotes?: boolean | null;
  showPaymentInstructions?: boolean | null;
  showBankDetails?: boolean | null;
  showClientTaxNumber?: boolean | null;
  showSignatureBlock?: boolean | null;
  showPageNumbers?: boolean | null;
  labelOverrides?: ThemeLabelOverrides | null;
  footerText?: string | null;
  thankYouNote?: string | null;
  paymentTermsText?: string | null;
  legalDisclaimer?: string | null;
}

/** The brand-asset fields that affect layout (§5.1.1 placement metadata). */
export interface BrandAssetRowLike {
  placement?: LogoPlacement | null;
  renderWidthPt?: string | number | null;
}

const HEX_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/**
 * A colour, or the fallback.
 *
 * Every colour reaching the renderer is validated here: theme colours are
 * user-supplied text that ends up inside a `style` attribute, and `#0066cc` is
 * the only shape that is ever legitimate. Anything else — an injected `;`, a
 * CSS function, an empty string — silently becomes the default rather than
 * being written into the document.
 */
export function safeColor(value: string | null | undefined, fallback: string): string {
  const trimmed = value?.trim() ?? "";
  return HEX_PATTERN.test(trimmed) ? trimmed : fallback;
}

/**
 * A font stack, or the fallback. Same reasoning as {@link safeColor}: font
 * families are free text that lands in a `style` attribute, so anything with a
 * quote, a semicolon, a brace or a `url(` is rejected wholesale.
 */
export function safeFontFamily(value: string | null | undefined, fallback: string): string {
  const trimmed = value?.trim() ?? "";
  if (trimmed === "" || trimmed.length > 200) return fallback;
  if (/[;{}()<>"'\\]/.test(trimmed)) return fallback;
  return trimmed;
}

function numberOr(value: string | number | null | undefined, fallback: number): number {
  if (value === null || value === undefined || value === "") return fallback;
  const parsed = typeof value === "number" ? value : Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function boolOr(value: boolean | null | undefined, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function text(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
}

/**
 * Splits `label_overrides` into label replacements and document-type titles.
 *
 * A key that names a document type ("invoice") renames that type's title; a key
 * that names a label ("total") replaces that label. Unknown keys are ignored
 * rather than trusted, so a stale override cannot inject a field.
 */
function applyOverrides(overrides: ThemeLabelOverrides | null | undefined): {
  labels: RenderThemeLabels;
  titles: Record<DocumentType, string>;
} {
  const labels: RenderThemeLabels = { ...DEFAULT_LABELS };
  const titles = { ...DEFAULT_RENDER_THEME.titles };

  for (const [key, raw] of Object.entries(overrides ?? {})) {
    const value = typeof raw === "string" ? raw.trim() : "";
    if (value === "") continue;

    if ((DOCUMENT_TYPES as readonly string[]).includes(key)) {
      titles[key as DocumentType] = value;
      continue;
    }
    if ((LABEL_KEYS as readonly string[]).includes(key)) {
      labels[key as RenderThemeLabelKey] = value;
    }
  }

  return { labels, titles };
}

/**
 * Turns a stored theme (and the brand asset it will be drawn with) into the
 * complete {@link RenderTheme} the components consume. `null` in, built-in
 * default out — resolution never fails.
 */
export function resolveRenderTheme(
  row: ThemeRowLike | null | undefined,
  brandAsset?: BrandAssetRowLike | null,
  pageOverrides?: Partial<RenderThemePage>,
): RenderTheme {
  const base = DEFAULT_RENDER_THEME;
  const { labels, titles } = applyOverrides(row?.labelOverrides);

  return {
    id: row?.id ?? null,
    name: text(row?.name) ?? base.name,
    layoutTemplateKey: text(row?.layoutTemplateKey) ?? base.layoutTemplateKey,
    colors: {
      primary: safeColor(row?.primaryColor, base.colors.primary),
      secondary: safeColor(row?.secondaryColor, base.colors.secondary),
      text: safeColor(row?.textColor, base.colors.text),
      mutedText: safeColor(row?.mutedTextColor, base.colors.mutedText),
      background: safeColor(row?.backgroundColor, base.colors.background),
      border: safeColor(row?.borderColor, base.colors.border),
      tableHeaderBackground: safeColor(
        row?.tableHeaderBackgroundColor,
        base.colors.tableHeaderBackground,
      ),
      tableHeaderText: safeColor(row?.tableHeaderTextColor, base.colors.tableHeaderText),
      totalsHighlight: safeColor(row?.totalsHighlightColor, base.colors.totalsHighlight),
    },
    fonts: {
      heading: safeFontFamily(row?.headingFontFamily, base.fonts.heading),
      body: safeFontFamily(row?.bodyFontFamily, base.fonts.body),
      baseSizePt: clamp(numberOr(row?.baseFontSizePt, base.fonts.baseSizePt), 6, 18),
      headingSizePt: clamp(numberOr(row?.headingFontSizePt, base.fonts.headingSizePt), 10, 48),
      lineHeight: clamp(numberOr(row?.lineHeight, base.fonts.lineHeight), 1, 2.5),
    },
    logo: {
      // The theme overrides the asset's own placement when it states one.
      placement: row?.logoPlacement ?? brandAsset?.placement ?? base.logo.placement,
      widthPt: clamp(numberOr(brandAsset?.renderWidthPt, base.logo.widthPt), 24, 320),
    },
    show: {
      logo: boolOr(row?.showLogo, base.show.logo),
      deliveryDate: boolOr(row?.showDeliveryDate, base.show.deliveryDate),
      dueDate: boolOr(row?.showDueDate, base.show.dueDate),
      unitColumn: boolOr(row?.showUnitColumn, base.show.unitColumn),
      quantityColumn: boolOr(row?.showQuantityColumn, base.show.quantityColumn),
      discountColumn: boolOr(row?.showDiscountColumn, base.show.discountColumn),
      taxColumn: boolOr(row?.showTaxColumn, base.show.taxColumn),
      lineNumbers: boolOr(row?.showLineNumbers, base.show.lineNumbers),
      taxBreakdown: boolOr(row?.showTaxBreakdown, base.show.taxBreakdown),
      depositRow: boolOr(row?.showDepositRow, base.show.depositRow),
      notes: boolOr(row?.showNotes, base.show.notes),
      paymentInstructions: boolOr(row?.showPaymentInstructions, base.show.paymentInstructions),
      bankDetails: boolOr(row?.showBankDetails, base.show.bankDetails),
      clientTaxNumber: boolOr(row?.showClientTaxNumber, base.show.clientTaxNumber),
      signatureBlock: boolOr(row?.showSignatureBlock, base.show.signatureBlock),
      pageNumbers: boolOr(row?.showPageNumbers, base.show.pageNumbers),
    },
    labels,
    titles,
    footer: {
      text: text(row?.footerText),
      thankYou: text(row?.thankYouNote),
      paymentTerms: text(row?.paymentTermsText),
      legalDisclaimer: text(row?.legalDisclaimer),
    },
    page: resolvePage(pageOverrides),
  };
}

/**
 * Page setup.
 *
 * The `themes` table carries no page-size or margin columns, so this is the one
 * part of the theme that cannot yet be persisted — see `schemaChangesNeeded`.
 * Callers may still override per export, which is what the exporter needs.
 */
export function resolvePage(overrides?: Partial<RenderThemePage>): RenderThemePage {
  const size = overrides?.size === "Letter" ? "Letter" : DEFAULT_PAGE.size;
  const margin = (value: number | undefined, fallback: number) =>
    clamp(numberOr(value, fallback), 0, 50);

  return {
    size,
    marginTopMm: margin(overrides?.marginTopMm, DEFAULT_PAGE.marginTopMm),
    marginRightMm: margin(overrides?.marginRightMm, DEFAULT_PAGE.marginRightMm),
    marginBottomMm: margin(overrides?.marginBottomMm, DEFAULT_PAGE.marginBottomMm),
    marginLeftMm: margin(overrides?.marginLeftMm, DEFAULT_PAGE.marginLeftMm),
  };
}

/** The heading a document of this type gets, after label overrides. */
export function documentTitle(theme: RenderTheme, type: DocumentType): string {
  return theme.titles[type] ?? DOCUMENT_TYPE_META[type].label;
}
