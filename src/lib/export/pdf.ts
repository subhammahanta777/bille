import "server-only";

/**
 * PDF export for a single document (§4.2 — "download as PDF"), via the shared
 * renderer.
 *
 * `src/lib/render/document-template.tsx`'s whole reason to exist is that the
 * preview, the email and the PDF must render "identically" (§5.1.3) because
 * they walk the same `DocumentSheet` component over the same
 * `DocumentRenderModel`. This module's only job is to *build* that model for
 * one document — resolving its branding through `src/lib/brand`, its theme
 * through `src/lib/render/theme`, its money through `src/lib/money` — and hand
 * it to a headless Chromium (already vendored via `puppeteer`) for print.
 *
 * Access is `view_document`, not `export_data`: a PDF is a rendering of one
 * document a caller can already open on screen (any active role, per §3), not
 * a bulk export of financial records. The bulk CSV/backup datasets in
 * `rows.ts` and `backup.ts` are what `export_data` gates.
 */

import { and, asc, eq } from "drizzle-orm";
import { createElement } from "react";

import { db } from "@/db/client";
import { clients, documentLineItems, documents, payments, users } from "@/db/schema";
import { requirePermission } from "@/lib/auth/rbac";
import { brandAssetDataUri, resolveBranding } from "@/lib/brand/resolve";
import { DOCUMENT_TYPE_META, isUuid } from "@/lib/documents/types";
import { add, money, subtract, zero } from "@/lib/money/money";
import { DocumentSheet } from "@/lib/render/document-template";
import { compactLines, documentFileTitle, documentFilename } from "@/lib/render/format";
import { withRenderSlot } from "@/lib/render/render";
import { pageCss } from "@/lib/render/styles";
import { resolveRenderTheme } from "@/lib/render/theme";
import type {
  DocumentRenderModel,
  RenderBankDetails,
  RenderLineItem,
  RenderLogo,
  RenderSignature,
  RenderTaxRow,
} from "@/lib/render/types";
import { businessAddressLines, paymentBlock } from "@/lib/settings/print";
import { getSettings } from "@/lib/settings/queries";

const SETTINGS_FALLBACK = { businessName: "", defaultLocale: "en-GB" } as const;

/**
 * Everything the render model needs, in one round trip beyond what
 * `getSettings` and `resolveBranding` already fetch.
 *
 * Scoped to `businessId` in the query itself, not fetched-then-checked — a
 * document id from another tenant must come back exactly like a nonexistent
 * one, and filtering here means it never does.
 */
async function loadDocument(documentId: string, businessId: string) {
  const [row] = await db
    .select({ document: documents, client: clients })
    .from(documents)
    .leftJoin(clients, eq(clients.id, documents.clientId))
    .where(and(eq(documents.id, documentId), eq(documents.businessId, businessId)))
    .limit(1);
  if (!row) return null;

  const [lineRows, paymentRows, createdByRow] = await Promise.all([
    db
      .select()
      .from(documentLineItems)
      .where(eq(documentLineItems.documentId, documentId))
      .orderBy(asc(documentLineItems.sortOrder), asc(documentLineItems.createdAt)),
    db
      .select({ amount: payments.amount, currency: payments.currency })
      .from(payments)
      .where(eq(payments.documentId, documentId)),
    row.document.createdByUserId
      ? db
          .select({ name: users.name })
          .from(users)
          .where(eq(users.id, row.document.createdByUserId))
          .limit(1)
          .then((rows) => rows[0] ?? null)
      : Promise.resolve(null),
  ]);

  return { ...row, lines: lineRows, payments: paymentRows, createdByName: createdByRow?.name ?? null };
}

/** Mirrors `src/lib/render/view.ts#buildSignature` — kept in lockstep by hand. */
function buildSignature(createdByName: string | null): RenderSignature | null {
  if (!createdByName) return null;
  return { name: createdByName, role: null };
}

/**
 * Assembles the {@link DocumentRenderModel} for one document: the same shape
 * the on-screen preview and the emailed copy are built from.
 *
 * `null` when the id does not resolve to a document the caller may view —
 * `requirePermission` covers "signed out" and "not this role's document type"
 * and this covers "no such row", so a route handler can turn either into a
 * plain 404 without distinguishing them.
 */
export async function buildDocumentRenderModel(
  documentId: string,
): Promise<DocumentRenderModel | null> {
  const user = await requirePermission("view_document");
  if (!isUuid(documentId)) return null;

  const [loaded, settings, branding] = await Promise.all([
    loadDocument(documentId, user.businessId),
    getSettings(),
    resolveBranding({ documentId }),
  ]);
  if (!loaded) return null;

  const { document, client, lines, payments: paymentRows, createdByName } = loaded;
  const currency = document.currency;

  const theme = resolveRenderTheme(branding.theme, branding.asset);

  let logo: RenderLogo | null = null;
  if (branding.showLogo && branding.asset) {
    const src = await brandAssetDataUri(branding.asset);
    if (src) {
      logo = {
        src,
        alt: branding.asset.name,
        placement: branding.placement,
        widthPt: theme.logo.widthPt,
      };
    }
  }

  const renderLines: RenderLineItem[] = lines.map((line, index) => ({
    id: line.id,
    position: index + 1,
    description: line.description,
    quantity: line.quantity,
    unit: line.unit,
    unitPrice: line.unitPrice,
    discountPercent: line.discountPercent,
    taxRatePercent: line.taxRatePercent,
    gross: money(line.lineSubtotalAmount, line.currency),
    discount: money(line.lineDiscountAmount, line.currency),
    net: money(line.lineNetAmount, line.currency),
    tax: money(line.lineTaxAmount, line.currency),
    total: money(line.lineTotalAmount, line.currency),
  }));

  const total = money(document.totalAmount, currency);
  const deposit = money(document.depositAmount, currency);
  const amountPaid = paymentRows.reduce(
    (running, payment) => add(running, money(payment.amount, payment.currency)),
    zero(currency),
  );

  const taxBreakdown: RenderTaxRow[] = (document.taxBreakdown ?? []).map((row) => ({
    ratePercent: row.ratePercent,
    net: money(row.netAmount, currency),
    tax: money(row.taxAmount, currency),
  }));

  const business = {
    name: settings?.businessName ?? SETTINGS_FALLBACK.businessName,
    legalName: settings?.legalName ?? null,
    email: settings?.contactEmail ?? null,
    phone: settings?.contactPhone ?? null,
    website: settings?.website ?? null,
    addressLines: businessAddressLines(settings ?? {}),
    taxNumber: settings?.taxNumber ?? null,
    registrationNumber: settings?.companyRegistrationNumber ?? null,
    additionalTaxIdentifier: settings?.additionalTaxIdentifier ?? null,
  };

  const pay = paymentBlock(settings ?? {});
  const bank: RenderBankDetails | null =
    pay.bank.length > 0
      ? {
          accountName: settings?.bankAccountName ?? null,
          bankName: settings?.bankName ?? null,
          accountNumber: settings?.bankAccountNumber ?? null,
          sortCode: settings?.bankSortCode ?? null,
          iban: settings?.bankIban ?? null,
          bic: settings?.bankBic ?? null,
          address: settings?.bankAddress ?? null,
        }
      : null;

  const view: DocumentRenderModel["view"] = {
    id: document.id,
    documentType: document.documentType,
    status: document.status,
    number: document.number,
    reference: document.reference,
    issueDate: document.issueDate,
    deliveryDate: document.deliveryDate,
    dueDate: document.dueDate,
    currency,
    locale: settings?.defaultLocale ?? SETTINGS_FALLBACK.defaultLocale,
    business,
    client: client
      ? {
          companyName: client.companyName,
          contactPerson: client.contactPerson,
          email: client.email,
          phone: client.phone,
          addressLines: compactLines([
            client.billingAddressLine1,
            client.billingAddressLine2,
            [client.billingCity, client.billingRegion].filter(Boolean).join(", "),
            client.billingPostalCode,
            client.billingCountry,
          ]),
          taxNumber: client.taxNumber,
          registrationNumber: client.registrationNumber,
        }
      : null,
    logo,
    lines: renderLines,
    totals: {
      subtotal: money(document.subtotalAmount, currency),
      discountTotal: money(document.discountTotalAmount, currency),
      netTotal: money(document.netTotalAmount, currency),
      taxBreakdown,
      taxTotal: money(document.taxTotalAmount, currency),
      total,
      deposit: document.depositAmount > 0 ? deposit : null,
      depositPercent: document.depositPercent,
      balanceAfterDeposit: subtract(total, deposit),
      amountPaid,
      balanceDue: subtract(total, amountPaid),
    },
    notes: document.notes,
    footerText: document.footerText,
    paymentInstructions: document.paymentInstructions?.trim() || pay.instructions || null,
    bank,
    paymentMethods: pay.methods,
    taxNote: settings?.taxNote ?? null,
    signature: buildSignature(createdByName),
  };

  return { view, theme };
}

/**
 * `<title>` + full HTML `pageCss` wraps `DocumentSheet` in for print.
 *
 * `react-dom/server` is imported dynamically (not at module top level) for
 * the same reason `puppeteer` is below: a static import of it here is
 * reachable enough through this route's Server Component boundary that
 * Turbopack's production build refuses to trace it. Deferring it behind
 * `await import(...)` keeps it out of that static graph without changing
 * behaviour — this module already runs server-only (see the `server-only`
 * import above).
 */
async function printableHtml(model: DocumentRenderModel): Promise<string> {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const body = renderToStaticMarkup(createElement(DocumentSheet, { model, mode: "print" }));
  const title = documentFileTitle(
    model.view.business.name,
    DOCUMENT_TYPE_META[model.view.documentType].label,
    model.view.number,
  );
  const css = pageCss(model.theme, "print");

  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(
    title,
  )}</title><style>${css}</style></head><body>${body}</body></html>`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export interface RenderedDocumentPdf {
  bytes: Buffer;
  filename: string;
  title: string;
}

/**
 * Renders one document to PDF bytes through headless Chromium.
 *
 * `preferCSSPageSize: true` is what makes this "via the renderer" rather than
 * a second, PDF-specific layout: the page size and margins Chromium prints
 * with come from the `@page` rule `pageCss` already emits from the resolved
 * theme, the same theme the on-screen preview uses.
 */
export async function renderDocumentPdf(documentId: string): Promise<RenderedDocumentPdf | null> {
  const model = await buildDocumentRenderModel(documentId);
  if (!model) return null;

  const html = await printableHtml(model);

  /*
   * Inside the same process-wide budget `@/lib/render`'s renderer uses. This
   * module launches its **own** Chromium rather than sharing that one, so
   * without this the ceiling would only ever count half the renders happening
   * — and this is the heavier half, since a launch costs a whole browser
   * rather than a tab. One counter, both pipelines, or it is not a ceiling.
   *
   * ponytail: sharing the budget, not the browser. Collapsing the two
   * pipelines into one is the real fix and a bigger change than this file.
   */
  return withRenderSlot(async () => {
    const { default: puppeteer } = await import("puppeteer");

    const browser = await puppeteer.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
      protocolTimeout: 30_000,
    });

    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(15_000);
      // `setContent`'s wait-for options are narrower than `goto`'s (no
      // "networkidle*") — the HTML is generated locally with no further
      // requests to settle, so "load" (fires once the logo data: URI, if any,
      // has decoded) is both correct and all that is available here.
      await page.setContent(html, { waitUntil: "load" });
      const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true });

      return {
        bytes: Buffer.from(pdf),
        filename: documentFilename(
          DOCUMENT_TYPE_META[model.view.documentType].label,
          model.view.number,
        ),
        title: documentFileTitle(
          model.view.business.name,
          DOCUMENT_TYPE_META[model.view.documentType].label,
          model.view.number,
        ),
      };
    } finally {
      await browser.close();
    }
  });
}
