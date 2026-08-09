/**
 * The rendering contract (§5.1.3).
 *
 * "The chosen branding must render identically in the on-screen preview, the
 * emailed version, and the downloaded PDF." The only way to keep that promise
 * is to have exactly one description of *what* a document says and exactly one
 * description of *how* it looks, and to feed both to a single component tree.
 * Those two descriptions are {@link DocumentView} and {@link RenderTheme}, and
 * together they are the {@link DocumentRenderModel} every output takes.
 *
 * This module is deliberately **pure**: no database, no `server-only`, no
 * `next/*`. A BullMQ worker sending a reminder, a route handler streaming a
 * PDF, a Server Component drawing a preview and a unit test asserting identity
 * all build the same model and all get the same pixels.
 *
 * Two rules the types themselves enforce:
 *
 *  - **Money is `Money`.** Every amount below is a `{ amount, currency }` from
 *    `src/lib/money`, never a formatted string and never a float. Formatting
 *    happens once, inside the renderer, through `format()`.
 *  - **Nothing is hardcoded in the components.** Every colour, font, label,
 *    visibility flag and footer line the template can draw is a field on
 *    `RenderTheme`. If a component needs a value that is not here, the theme is
 *    missing a field — add it here, not a literal there.
 */

import type { DocumentStatus, DocumentType, LogoPlacement } from "@/db/schema";
import type { Money } from "@/lib/money/money";

export type { DocumentStatus, DocumentType, LogoPlacement };

/* -------------------------------------------------------------------------- */
/* Theme                                                                      */
/* -------------------------------------------------------------------------- */

/** The palette (§5.1.2). Hex strings, including the leading `#`. */
export interface RenderThemeColors {
  /** Headings, table header, totals emphasis. */
  primary: string;
  /** Quiet fills: meta panel, notes panel. */
  secondary: string;
  text: string;
  mutedText: string;
  background: string;
  border: string;
  tableHeaderBackground: string;
  tableHeaderText: string;
  totalsHighlight: string;
}

export interface RenderThemeFonts {
  heading: string;
  body: string;
  /** Points. Everything else is derived from this by a fixed ratio. */
  baseSizePt: number;
  headingSizePt: number;
  lineHeight: number;
}

/** Field-visibility flags (§5.1.2). Every one of these is honoured. */
export interface RenderThemeVisibility {
  logo: boolean;
  deliveryDate: boolean;
  dueDate: boolean;
  unitColumn: boolean;
  quantityColumn: boolean;
  discountColumn: boolean;
  taxColumn: boolean;
  lineNumbers: boolean;
  taxBreakdown: boolean;
  depositRow: boolean;
  notes: boolean;
  paymentInstructions: boolean;
  bankDetails: boolean;
  clientTaxNumber: boolean;
  signatureBlock: boolean;
  pageNumbers: boolean;
}

/**
 * Every string the template can print that is not document data.
 *
 * Themes override these by key (`themes.label_overrides`), which is how "Total"
 * becomes "Amount due" without touching a component. Document-type names are
 * overridden with the document type as the key — `{ "invoice": "Tax invoice" }`
 * — exactly as the schema comment describes.
 */
export interface RenderThemeLabels {
  from: string;
  billedTo: string;
  deliverTo: string;
  number: string;
  issueDate: string;
  deliveryDate: string;
  dueDate: string;
  reference: string;
  lineNumber: string;
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  discount: string;
  taxRate: string;
  lineTotal: string;
  subtotal: string;
  discountTotal: string;
  net: string;
  tax: string;
  taxBreakdown: string;
  total: string;
  deposit: string;
  balanceAfterDeposit: string;
  amountPaid: string;
  balanceDue: string;
  notes: string;
  paymentInstructions: string;
  bankDetails: string;
  accountName: string;
  bankName: string;
  accountNumber: string;
  sortCode: string;
  iban: string;
  bic: string;
  paymentMethods: string;
  signature: string;
  signatureName: string;
  signatureDate: string;
  taxNumber: string;
  registrationNumber: string;
  page: string;
  continued: string;
}

export type RenderThemeLabelKey = keyof RenderThemeLabels;

export interface RenderThemeFooter {
  text: string | null;
  thankYou: string | null;
  paymentTerms: string | null;
  legalDisclaimer: string | null;
}

/** Physical page setup for the PDF. Millimetres, because print is metric. */
export interface RenderThemePage {
  size: "A4" | "Letter";
  marginTopMm: number;
  marginRightMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
}

export interface RenderThemeLogo {
  placement: LogoPlacement;
  /** Rendered width in points. Height follows the image's aspect ratio. */
  widthPt: number;
}

/**
 * A theme after resolution — document override, then document-type default,
 * then account default, then the built-in fallback. Nothing here is nullable
 * except genuinely optional prose, so the renderer never branches on "unset".
 */
export interface RenderTheme {
  /** `null` for the built-in fallback, which has no row. */
  id: string | null;
  name: string;
  layoutTemplateKey: string;
  colors: RenderThemeColors;
  fonts: RenderThemeFonts;
  logo: RenderThemeLogo;
  show: RenderThemeVisibility;
  labels: RenderThemeLabels;
  /** Per-document-type title, already resolved: `titles.invoice` = "Invoice". */
  titles: Record<DocumentType, string>;
  footer: RenderThemeFooter;
  page: RenderThemePage;
}

/* -------------------------------------------------------------------------- */
/* Document view                                                              */
/* -------------------------------------------------------------------------- */

/** An address, already ordered for printing — no locale logic in components. */
export type AddressLines = readonly string[];

/** The issuing business (§5 business details). */
export interface RenderBusiness {
  name: string;
  legalName: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  addressLines: AddressLines;
  taxNumber: string | null;
  registrationNumber: string | null;
  additionalTaxIdentifier: string | null;
}

/** The client the document is addressed to (§4.6). */
export interface RenderClient {
  companyName: string;
  contactPerson: string | null;
  email: string | null;
  phone: string | null;
  addressLines: AddressLines;
  taxNumber: string | null;
  registrationNumber: string | null;
}

/** A logo, already resolved to something an `<img>` can load (§5.1.1). */
export interface RenderLogo {
  /**
   * A `data:` URI. Embedded rather than linked so the PDF is self-contained and
   * the preview needs no second authenticated request.
   */
  src: string;
  /**
   * What the *email* should point at instead, when the caller has somewhere
   * better to send it (a `cid:` attachment reference, or an absolute https URL).
   * Falls back to `src`.
   */
  emailSrc?: string;
  alt: string;
  placement: LogoPlacement;
  widthPt: number;
}

export interface RenderLineItem {
  id: string;
  /** 1-based, for the line-number column. */
  position: number;
  description: string;
  /** Decimal string, never a float. */
  quantity: string;
  unit: string | null;
  /** MAJOR units, as stored — sub-cent unit prices stay exact. */
  unitPrice: string;
  discountPercent: string;
  taxRatePercent: string;
  gross: Money;
  discount: Money;
  net: Money;
  tax: Money;
  /** `net + tax`. */
  total: Money;
}

/** One row of the per-rate tax breakdown (§4.2, and what VAT regimes expect). */
export interface RenderTaxRow {
  ratePercent: string;
  net: Money;
  tax: Money;
}

export interface RenderTotals {
  subtotal: Money;
  discountTotal: Money;
  netTotal: Money;
  taxBreakdown: readonly RenderTaxRow[];
  taxTotal: Money;
  total: Money;
  /** Requested up front, or `null` when none was asked for. */
  deposit: Money | null;
  /** Set when the deposit was expressed as a percentage. */
  depositPercent: string | null;
  balanceAfterDeposit: Money;
  amountPaid: Money;
  balanceDue: Money;
}

/** Bank details for the payment instructions block (§5). Never credentials. */
export interface RenderBankDetails {
  accountName: string | null;
  bankName: string | null;
  accountNumber: string | null;
  sortCode: string | null;
  iban: string | null;
  bic: string | null;
  address: string | null;
}

export interface RenderSignature {
  /** Who signs — usually the business contact. */
  name: string | null;
  role: string | null;
}

/**
 * Everything a rendered document says.
 *
 * Assembled once by `buildDocumentRenderModel` and then treated as immutable:
 * the preview, the email and the PDF are three renderings of *this object*, not
 * three queries that hopefully agree.
 */
export interface DocumentView {
  id: string;
  documentType: DocumentType;
  status: DocumentStatus;
  /** `null` only for a draft that has not been numbered yet. */
  number: string | null;
  reference: string | null;

  issueDate: string | null;
  deliveryDate: string | null;
  dueDate: string | null;

  currency: string;
  /** BCP 47, from settings. Drives date and number formatting. */
  locale: string;

  business: RenderBusiness;
  client: RenderClient | null;
  logo: RenderLogo | null;

  lines: readonly RenderLineItem[];
  totals: RenderTotals;

  notes: string | null;
  /** Document-level override of the theme footer. */
  footerText: string | null;
  paymentInstructions: string | null;
  bank: RenderBankDetails | null;
  /** "Bank transfer", "Card" — the methods §5 says are accepted. */
  paymentMethods: readonly string[];
  taxNote: string | null;
  signature: RenderSignature | null;
}

/** The pair every renderer takes. One model in, three identical outputs. */
export interface DocumentRenderModel {
  view: DocumentView;
  theme: RenderTheme;
}

/* -------------------------------------------------------------------------- */
/* Render options                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Which of the three outputs is being produced.
 *
 * The component tree is the same for all three; the mode only changes the page
 * chrome around it — a screen frame, an email-client-safe wrapper, or print
 * rules with a repeating table header. It must never change a colour, a font,
 * a label or a number.
 */
export type RenderMode = "preview" | "email" | "print";

export interface RenderOptions {
  /** Overrides `theme.page` for a one-off export. */
  page?: Partial<RenderThemePage>;
  /** Diagonal stamp across the sheet, e.g. "DRAFT" or "COPY". */
  watermark?: string | null;
  /** Email width in pixels. Ignored outside email mode. */
  emailWidthPx?: number;
}
