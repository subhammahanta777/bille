import { afterAll, describe, expect, it } from "vitest";

import { money } from "../money/money";
import {
  closeRenderBrowser,
  renderDocumentEmailHtml,
  renderDocumentHtml,
  renderDocumentPdf,
  renderDocumentPrintHtml,
} from "./render";
import { DEFAULT_RENDER_THEME } from "./theme";
import type { DocumentRenderModel, DocumentView } from "./types";

/**
 * §5.1.3's whole promise — "the chosen branding must render identically in
 * the on-screen preview, the emailed version, and the downloaded PDF" — only
 * holds if the three renderers really do share one component tree. This spec
 * proves it two ways: (1) the same `DocumentView` produces byte-identical
 * money strings and theme colours whether it goes through the preview path or
 * the exact HTML handed to Chromium for print, and (2) that print HTML really
 * does turn into a PDF when it goes through Puppeteer.
 */

const GBP = (minorUnits: number) => money(minorUnits, "GBP");

function fixtureView(): DocumentView {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    documentType: "invoice",
    status: "sent",
    number: "INV-26-014",
    reference: "PO-9981",
    issueDate: "2026-08-01",
    deliveryDate: "2026-08-01",
    dueDate: "2026-08-15",
    currency: "GBP",
    locale: "en-GB",
    business: {
      name: "Rowe Studio Ltd",
      legalName: "Rowe Studio Limited",
      email: "billing@rowestudio.test",
      phone: "+44 20 7946 0991",
      website: "https://rowestudio.test",
      addressLines: ["14 Riverside Court", "London", "EC1A 1AA"],
      taxNumber: "GB123456789",
      registrationNumber: "09876543",
      additionalTaxIdentifier: null,
    },
    client: {
      companyName: "Acme Retail Ltd",
      contactPerson: "Priya Shah",
      email: "priya@acmeretail.test",
      phone: "+44 161 496 0002",
      addressLines: ["1 High Street", "Manchester", "M1 1AE"],
      taxNumber: "GB987654321",
      registrationNumber: null,
    },
    logo: null,
    lines: [
      {
        id: "l1",
        position: 1,
        description: "Brand identity workshop",
        quantity: "2",
        unit: "day",
        unitPrice: "450.00",
        discountPercent: "10",
        taxRatePercent: "20",
        gross: GBP(90000),
        discount: GBP(9000),
        net: GBP(81000),
        tax: GBP(16200),
        total: GBP(97200),
      },
      {
        id: "l2",
        position: 2,
        description: "Printed collateral",
        quantity: "500",
        unit: "item",
        unitPrice: "1.20",
        discountPercent: "0",
        taxRatePercent: "5",
        gross: GBP(60000),
        discount: GBP(0),
        net: GBP(60000),
        tax: GBP(3000),
        total: GBP(63000),
      },
    ],
    totals: {
      subtotal: GBP(150000),
      discountTotal: GBP(9000),
      netTotal: GBP(141000),
      taxBreakdown: [
        { ratePercent: "5", net: GBP(60000), tax: GBP(3000) },
        { ratePercent: "20", net: GBP(81000), tax: GBP(16200) },
      ],
      taxTotal: GBP(19200),
      total: GBP(160200),
      deposit: GBP(50000),
      depositPercent: null,
      balanceAfterDeposit: GBP(110200),
      amountPaid: GBP(0),
      balanceDue: GBP(160200),
    },
    notes: "Thank you for the opportunity — happy to walk through this on a call.",
    footerText: null,
    paymentInstructions: "Please pay by bank transfer within 14 days.",
    bank: {
      accountName: "Rowe Studio Ltd",
      bankName: "Metro Bank",
      accountNumber: "12345678",
      sortCode: "04-00-04",
      iban: null,
      bic: null,
      address: null,
    },
    paymentMethods: ["Bank transfer", "Card"],
    taxNote: null,
    signature: { name: "Alex Rowe", role: "Director" },
  };
}

function fixtureModel(): DocumentRenderModel {
  return { view: fixtureView(), theme: DEFAULT_RENDER_THEME };
}

/** Every "£1,234.56"-shaped substring, in appearance order. */
function moneyTokens(html: string): string[] {
  return html.match(/£-?[\d,]+\.\d{2}/g) ?? [];
}

describe("render identity (§5.1.3)", () => {
  it("prints the same formatted totals in the preview, the email and the PDF's print HTML", async () => {
    const model = fixtureModel();

    const preview = await renderDocumentHtml(model);
    const email = await renderDocumentEmailHtml(model);
    const print = await renderDocumentPrintHtml(model);

    const previewAmounts = moneyTokens(preview);
    const emailAmounts = moneyTokens(email);
    const printAmounts = moneyTokens(print);

    // Sanity: the fixture actually produced money to compare.
    expect(previewAmounts.length).toBeGreaterThan(5);

    expect(emailAmounts).toEqual(previewAmounts);
    expect(printAmounts).toEqual(previewAmounts);

    // The grand total, specifically — not just "some amount" — is identical
    // and correctly rounded in all three: 141000 + 19200 = 160200 minor units.
    expect(previewAmounts).toContain("£1,602.00");
    expect(emailAmounts).toContain("£1,602.00");
    expect(printAmounts).toContain("£1,602.00");
  });

  it("uses the identical theme values — colours, fonts, labels — in every output", async () => {
    const model = fixtureModel();
    const { theme } = model;

    const preview = await renderDocumentHtml(model);
    const print = await renderDocumentPrintHtml(model);
    const email = await renderDocumentEmailHtml(model);

    const countOf = (haystack: string, needle: string) =>
      haystack.split(needle).length - 1;

    // The brand colour, the heading font and a theme label all appear the
    // same number of times whichever mode produced the markup — nothing in
    // `render.ts` is allowed to add, drop or substitute one per mode.
    for (const needle of [theme.colors.primary, theme.fonts.heading, theme.labels.total]) {
      const previewCount = countOf(preview, needle);
      expect(previewCount).toBeGreaterThan(0);
      expect(countOf(print, needle)).toBe(previewCount);
      expect(countOf(email, needle)).toBe(previewCount);
    }
  });

  it("presents the preview as a complete A4 page", async () => {
    const preview = await renderDocumentHtml(fixtureModel());

    expect(preview).toContain("body {\n      width: 210mm;\n      min-height: 297mm;");
    expect(preview).toContain("padding: 16mm 14mm 16mm 14mm;");
    expect(preview).toContain("width: 100%;");
    expect(preview).toContain("min-height: calc(297mm - 32mm);");
  });

  it("renders a real PDF from that same model", async () => {
    const model = fixtureModel();

    const pdf = await renderDocumentPdf(model);

    expect(Buffer.isBuffer(pdf)).toBe(true);
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.byteLength).toBeGreaterThan(1000);
  }, 30_000);

  afterAll(async () => {
    await closeRenderBrowser();
  });
});

/**
 * The template picker is only real if the renderer actually branches on
 * `layoutTemplateKey`. Before this, classic/modern/compact rendered identically.
 * `classic` must stay byte-for-byte identical to the default so no existing
 * document's PDF silently shifts; `modern` and `compact` must be visibly (here,
 * textually) distinct — and from each other.
 */
describe("layout templates render distinctly (R1)", () => {
  const withLayout = (key: string): DocumentRenderModel => ({
    view: fixtureView(),
    theme: { ...DEFAULT_RENDER_THEME, layoutTemplateKey: key },
  });

  it("classic is byte-identical to the default layout (no regression for existing docs)", async () => {
    const classic = await renderDocumentHtml(withLayout("classic"));
    const dflt = await renderDocumentHtml(fixtureModel());
    expect(classic).toEqual(dflt);
  });

  it("modern bands the header and compact tightens density; all three differ", async () => {
    const classic = await renderDocumentHtml(withLayout("classic"));
    const modern = await renderDocumentHtml(withLayout("modern"));
    const compact = await renderDocumentHtml(withLayout("compact"));

    expect(modern).not.toEqual(classic);
    expect(compact).not.toEqual(classic);
    expect(modern).not.toEqual(compact);

    // Modern's header rule uses the theme's own primary — layout and colour stay
    // orthogonal (a change of template never invents a colour).
    const band = `2pt solid ${DEFAULT_RENDER_THEME.colors.primary}`;
    expect(modern).toContain(band);
    expect(classic).not.toContain(band);
    expect(compact).not.toContain(band);
  });

  it("all seven templates render and are pairwise distinct", async () => {
    const keys = ["classic", "modern", "compact", "vintage", "genz", "legend", "service"];
    const htmls = await Promise.all(keys.map((key) => renderDocumentHtml(withLayout(key))));

    for (const html of htmls) {
      expect(html.length).toBeGreaterThan(1000);
    }

    // Pairwise distinct: no two templates collapse to the same markup.
    for (let i = 0; i < htmls.length; i += 1) {
      for (let j = i + 1; j < htmls.length; j += 1) {
        expect(htmls[i], `${keys[i]} vs ${keys[j]}`).not.toEqual(htmls[j]);
      }
    }
  });

  it("classic stays byte-identical to the default even with the new templates present", async () => {
    const classic = await renderDocumentHtml(withLayout("classic"));
    const dflt = await renderDocumentHtml(fixtureModel());
    expect(classic).toEqual(dflt);
  });

  it("each new template carries its own cheap marker", async () => {
    const { colors } = DEFAULT_RENDER_THEME;
    const classic = await renderDocumentHtml(withLayout("classic"));

    // vintage: bordered ledger box uses the text colour.
    const vintage = await renderDocumentHtml(withLayout("vintage"));
    expect(vintage).toContain(`2pt solid ${colors.text}`);
    expect(classic).not.toContain(`2pt solid ${colors.text}`);

    // genz: full-width header band painted in the theme primary.
    const genz = await renderDocumentHtml(withLayout("genz"));
    expect(genz).toContain(`background-color:${colors.primary}`);
    expect(classic).not.toContain(`background-color:${colors.primary}`);

    // legend: heavy 3pt primary rule under the header.
    const legend = await renderDocumentHtml(withLayout("legend"));
    expect(legend).toContain(`3pt solid ${colors.primary}`);
    expect(classic).not.toContain(`3pt solid ${colors.primary}`);

    // service: header cells go transparent (no filled band).
    const service = await renderDocumentHtml(withLayout("service"));
    expect(service).toContain("background-color:transparent");
    expect(classic).not.toContain("background-color:transparent");
  });
});
