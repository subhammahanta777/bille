import "server-only";

/**
 * Reads a document out of the database and into the one pair the renderer
 * takes: a {@link DocumentView} and a resolved {@link RenderTheme}
 * (§5.1.3). Everything in `./document-template.tsx` downstream of this file is
 * pure; this is the one place that touches Postgres.
 *
 * **No permission guard**, deliberately, matching `src/lib/brand/resolve.ts`
 * (which this module calls into): a BullMQ worker sending a payment reminder
 * has no session to check, and the document it is rendering was already
 * authorised when it was queued. Every caller that *does* have a session —
 * the PDF route in `src/app/api/documents/**`, a future preview page — must
 * call `requirePermission("view_document")` itself before reaching here.
 */

import { and, asc, eq } from "drizzle-orm";

import { db } from "@/db/client";
import {
  clients,
  documentLineItems,
  documents,
  payments,
  settings,
  users,
  type Client,
  type Document,
  type DocumentLineItem,
  type Settings,
} from "@/db/schema";
import { add, money, subtract, zero, type Money } from "@/lib/money/money";
import { resolveBranding, brandAssetDataUri } from "@/lib/brand/resolve";
import { PAYMENT_METHOD_LABELS } from "@/lib/documents/types";

import { compactLines } from "./format";
import { resolveRenderTheme, type BrandAssetRowLike, type ThemeRowLike } from "./theme";
import type {
  DocumentRenderModel,
  RenderBankDetails,
  RenderBusiness,
  RenderClient,
  RenderLineItem,
  RenderLogo,
  RenderSignature,
  RenderTaxRow,
  RenderThemePage,
  RenderTotals,
} from "./types";

/* -------------------------------------------------------------------------- */
/* Small builders                                                            */
/* -------------------------------------------------------------------------- */

function businessAddressLines(row: Settings | null): readonly string[] {
  if (!row) return [];
  const cityLine = [row.city, row.region].filter((part) => Boolean(part?.trim())).join(", ");
  return compactLines([row.addressLine1, row.addressLine2, cityLine || null, row.postalCode, row.country]);
}

function clientAddressLines(row: Client): readonly string[] {
  const cityLine = [row.billingCity, row.billingRegion]
    .filter((part) => Boolean(part?.trim()))
    .join(", ");
  return compactLines([
    row.billingAddressLine1,
    row.billingAddressLine2,
    cityLine || null,
    row.billingPostalCode,
    row.billingCountry,
  ]);
}

function buildBusiness(row: Settings | null): RenderBusiness {
  return {
    name: row?.businessName?.trim() || "",
    legalName: row?.legalName ?? null,
    email: row?.contactEmail ?? null,
    phone: row?.contactPhone ?? null,
    website: row?.website ?? null,
    addressLines: businessAddressLines(row),
    taxNumber: row?.taxNumber ?? null,
    registrationNumber: row?.companyRegistrationNumber ?? null,
    additionalTaxIdentifier: row?.additionalTaxIdentifier ?? null,
  };
}

function buildClient(row: Client | null): RenderClient | null {
  if (!row) return null;
  return {
    companyName: row.companyName,
    contactPerson: row.contactPerson,
    email: row.email,
    phone: row.phone,
    addressLines: clientAddressLines(row),
    taxNumber: row.taxNumber,
    registrationNumber: row.registrationNumber,
  };
}

function buildBank(row: Settings | null): RenderBankDetails | null {
  if (!row) return null;
  const hasAny = [
    row.bankAccountName,
    row.bankName,
    row.bankAccountNumber,
    row.bankSortCode,
    row.bankIban,
    row.bankBic,
    row.bankAddress,
  ].some((value) => Boolean(value?.trim()));
  if (!hasAny) return null;

  return {
    accountName: row.bankAccountName,
    bankName: row.bankName,
    accountNumber: row.bankAccountNumber,
    sortCode: row.bankSortCode,
    iban: row.bankIban,
    bic: row.bankBic,
    address: row.bankAddress,
  };
}

function buildPaymentMethods(row: Settings | null): readonly string[] {
  if (!row) return [];
  const methods: string[] = [];
  if (row.acceptsBankTransfer) methods.push(PAYMENT_METHOD_LABELS.bank_transfer);
  if (row.acceptsCard) methods.push(PAYMENT_METHOD_LABELS.card);
  if (row.acceptsPaypal) methods.push(PAYMENT_METHOD_LABELS.paypal);
  if (row.acceptsCash) methods.push(PAYMENT_METHOD_LABELS.cash);
  if (row.acceptsCheque) methods.push(PAYMENT_METHOD_LABELS.cheque);
  return methods;
}

function buildLine(row: DocumentLineItem, position: number): RenderLineItem {
  const currency = row.currency;
  return {
    id: row.id,
    position,
    description: row.description,
    quantity: row.quantity,
    unit: row.unit,
    unitPrice: row.unitPrice,
    discountPercent: row.discountPercent,
    taxRatePercent: row.taxRatePercent,
    gross: money(row.lineSubtotalAmount, currency),
    discount: money(row.lineDiscountAmount, currency),
    net: money(row.lineNetAmount, currency),
    tax: money(row.lineTaxAmount, currency),
    total: money(row.lineTotalAmount, currency),
  };
}

/**
 * The document's own frozen totals, wrapped as `Money` — never recomputed.
 * `document.taxBreakdown` is the per-rate split `calculateDocumentTotals` made
 * at save time; printing anything else would let a reprint disagree with the
 * number the client was originally sent.
 */
function buildTotals(document: Document, paid: Money): RenderTotals {
  const currency = document.currency;
  const total = money(document.totalAmount, currency);
  const deposit = document.depositAmount !== 0 ? money(document.depositAmount, currency) : null;

  const taxBreakdown: RenderTaxRow[] = (document.taxBreakdown ?? []).map((row) => ({
    ratePercent: row.ratePercent,
    net: money(row.netAmount, currency),
    tax: money(row.taxAmount, currency),
  }));

  return {
    subtotal: money(document.subtotalAmount, currency),
    discountTotal: money(document.discountTotalAmount, currency),
    netTotal: money(document.netTotalAmount, currency),
    taxBreakdown,
    taxTotal: money(document.taxTotalAmount, currency),
    total,
    deposit,
    depositPercent: document.depositPercent,
    balanceAfterDeposit: deposit ? subtract(total, deposit) : total,
    amountPaid: paid,
    balanceDue: subtract(total, paid),
  };
}

/* -------------------------------------------------------------------------- */
/* Assembly                                                                   */
/* -------------------------------------------------------------------------- */

export interface BuildDocumentRenderModelOptions {
  /** Per-export page override — the download button's "Letter" toggle, etc. */
  pageOverrides?: Partial<RenderThemePage>;
  /**
   * Constrain the lookup to one business. A caller that resolves the id from a
   * *session* (the authenticated PDF route) MUST pass this: without it the
   * builder loads any document by id alone, and any signed-in user could then
   * read another tenant's document by guessing or harvesting its UUID. Callers
   * that resolve the id from a per-document token (public links) or from a
   * query already scoped to a business (the delivery flow, the recurring
   * worker) legitimately leave it unset — the id itself is already tenant-safe
   * there.
   */
  businessId?: string;
}

/**
 * Everything the renderer needs for one document, in one round trip's worth of
 * queries. Returns `null` when the id does not resolve to a document — the
 * caller (a route handler, a worker) decides what a missing document means.
 */
export async function buildDocumentRenderModel(
  documentId: string,
  options: BuildDocumentRenderModelOptions = {},
): Promise<DocumentRenderModel | null> {
  const [document] = await db
    .select()
    .from(documents)
    .where(
      options.businessId
        ? and(eq(documents.id, documentId), eq(documents.businessId, options.businessId))
        : eq(documents.id, documentId),
    )
    .limit(1);
  if (!document) return null;

  const [lineRows, clientRow, settingsRow, branding, paymentRows, createdByRow] = await Promise.all([
    db
      .select()
      .from(documentLineItems)
      .where(eq(documentLineItems.documentId, documentId))
      .orderBy(asc(documentLineItems.sortOrder), asc(documentLineItems.createdAt)),
    document.clientId
      ? db.select().from(clients).where(eq(clients.id, document.clientId)).limit(1).then((rows) => rows[0] ?? null)
      : Promise.resolve(null),
    db.select().from(settings).where(eq(settings.businessId, document.businessId)).limit(1).then((rows) => rows[0] ?? null),
    resolveBranding({ documentId }),
    db.select().from(payments).where(eq(payments.documentId, documentId)),
    document.createdByUserId
      ? db
          .select({ name: users.name })
          .from(users)
          .where(eq(users.id, document.createdByUserId))
          .limit(1)
          .then((rows) => rows[0] ?? null)
      : Promise.resolve(null),
  ]);

  const currency = document.currency;
  const paid = paymentRows.reduce(
    (running, payment) => add(running, money(payment.amount, payment.currency)),
    zero(currency),
  );

  const theme = resolveRenderTheme(
    branding.theme as ThemeRowLike | null,
    branding.asset as BrandAssetRowLike | null,
    options.pageOverrides,
  );

  // Reads placement/width off the already-resolved theme rather than off
  // `branding` directly, so the logo the template positions and the logo this
  // view describes can never disagree about where it sits or how wide it is.
  const logo = await buildLogo(branding, theme.logo);
  const signature = buildSignature(createdByRow?.name ?? null);

  return {
    theme,
    view: {
      id: document.id,
      documentType: document.documentType,
      status: document.status,
      number: document.number,
      reference: document.reference,
      issueDate: document.issueDate,
      deliveryDate: document.deliveryDate,
      dueDate: document.dueDate,
      currency,
      locale: settingsRow?.defaultLocale || "en-GB",
      business: buildBusiness(settingsRow),
      client: buildClient(clientRow),
      logo,
      lines: lineRows.map(buildLine),
      totals: buildTotals(document, paid),
      notes: document.notes,
      footerText: document.footerText,
      paymentInstructions: document.paymentInstructions?.trim() || settingsRow?.paymentInstructions || null,
      bank: buildBank(settingsRow),
      paymentMethods: buildPaymentMethods(settingsRow),
      taxNote: settingsRow?.taxNote ?? null,
      signature,
    },
  };
}

async function buildLogo(
  branding: Awaited<ReturnType<typeof resolveBranding>>,
  themeLogo: { placement: RenderLogo["placement"]; widthPt: number },
): Promise<RenderLogo | null> {
  if (!branding.showLogo || !branding.asset) return null;

  const src = await brandAssetDataUri(branding.asset);
  if (!src) return null;

  return {
    src,
    alt: branding.asset.originalFilename || "Logo",
    placement: themeLogo.placement,
    widthPt: themeLogo.widthPt,
  };
}

function buildSignature(createdByName: string | null): RenderSignature | null {
  if (!createdByName) return null;
  return { name: createdByName, role: null };
}
