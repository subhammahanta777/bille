import { describe, expect, it } from "vitest";

import { parseGuestDraft, type GuestDraft } from "@/lib/landing/draft";
import { calculateDocumentTotals } from "@/lib/money/totals";

import { buildGuestRenderModel } from "./guest-view";
import { DEFAULT_RENDER_THEME } from "./theme";

/**
 * The guest sheet's only reason to exist is that it is the *same* sheet: the
 * figure a signed-out visitor is quoted has to survive the claim unchanged, and
 * an unparseable theme key or a missing client has to degrade rather than throw
 * — the preview route answers 204 on invalid input, so anything that gets this
 * far already validated and must render.
 *
 * Everything here goes through `parseGuestDraft`, not a hand-built object, so
 * the fixtures carry the same defaults (`saveToCatalogue`, `discountPercent`)
 * the browser's own drafts do.
 */

function draft(overrides: Record<string, unknown> = {}): GuestDraft {
  const parsed = parseGuestDraft({
    claimId: "3f1a6c5e-7b2d-4c8f-9a41-0d5e6f7a8b90",
    savedAt: 1_754_800_000_000,
    business: { name: "Rowe Studio", city: "London", country: "United Kingdom" },
    client: { companyName: "Acme Retail Ltd", city: "Manchester" },
    currency: "GBP",
    issueDate: "2026-08-10",
    themeKey: "ink",
    lines: [
      { description: "Workshop", quantity: "2", unitPrice: "450", discountPercent: "10", taxRatePercent: "20" },
      { description: "Print run", quantity: "500", unitPrice: "1.20", taxRatePercent: "5" },
    ],
    ...overrides,
  });
  if (!parsed) throw new Error("fixture does not satisfy guestDraftSchema");
  return parsed;
}

describe("buildGuestRenderModel", () => {
  it("takes every figure from calculateDocumentTotals", () => {
    const source = draft();
    const { view } = buildGuestRenderModel(source);

    const expected = calculateDocumentTotals({
      currency: "GBP",
      lines: source.lines.map((line) => ({
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        discountPercent: line.discountPercent,
        taxRatePercent: line.taxRatePercent,
      })),
    });

    expect(view.totals.subtotal).toEqual(expected.subtotal);
    expect(view.totals.discountTotal).toEqual(expected.discountTotal);
    expect(view.totals.netTotal).toEqual(expected.netTotal);
    expect(view.totals.taxTotal).toEqual(expected.taxTotal);
    expect(view.totals.total).toEqual(expected.total);
    // Two rates in, two rows out — a guest invoice gets the same per-rate split
    // a VAT regime expects, not one blended figure.
    expect(view.totals.taxBreakdown.map((row) => row.ratePercent)).toEqual(["5", "20"]);

    // Nothing anonymous can have been paid, so the balance is the whole total.
    expect(view.totals.amountPaid).toEqual({ amount: 0, currency: "GBP" });
    expect(view.totals.balanceDue).toEqual(expected.total);
    expect(view.totals.deposit).toBeNull();

    // Per-line tax is apportioned by the same engine, so the column the sheet
    // prints still sums to the breakdown.
    expect(view.lines.map((line) => line.tax)).toEqual(expected.lines.map((line) => line.tax));
    expect(view.lines[0]!.total).toEqual({ amount: 81000 + 16200, currency: "GBP" });
  });

  it("falls back to Classic for a theme key that no longer exists", () => {
    const { theme } = buildGuestRenderModel(draft({ themeKey: "midnight-neon" }));

    expect(theme.name).toBe("Classic");
    expect(theme.colors.primary).toBe(DEFAULT_RENDER_THEME.colors.primary);
  });

  it("applies the draft's layout without disturbing the preset's colours", () => {
    // The fixture picks the "ink" preset (primary #1d1d1f). Layout and colour
    // are independent axes: choosing a layout must not repaint the theme.
    const { theme } = buildGuestRenderModel(draft({ layoutTemplateKey: "modern" }));

    expect(theme.layoutTemplateKey).toBe("modern");
    expect(theme.colors.primary).toBe("#1d1d1f");
    expect(theme.colors.primary).not.toBe(DEFAULT_RENDER_THEME.colors.primary);
  });

  it("omits the logo when the visitor uploaded none", () => {
    expect(buildGuestRenderModel(draft()).view.logo).toBeNull();
  });

  it("carries an uploaded logo at the resolved theme's placement", () => {
    const src = "data:image/png;base64,iVBORw0KGgo=";
    const { view, theme } = buildGuestRenderModel(draft({ logo: src }));

    expect(view.logo).toEqual({
      src,
      alt: "Logo",
      placement: theme.logo.placement,
      widthPt: theme.logo.widthPt,
    });
  });

  it("omits the client block until the visitor names one", () => {
    const { view } = buildGuestRenderModel(draft({ client: { city: "Manchester" } }));

    expect(view.client).toBeNull();
  });

  it("drops blank address rows rather than printing empty lines", () => {
    const { view } = buildGuestRenderModel(draft());

    expect(view.business.addressLines).toEqual(["London", "United Kingdom"]);
    expect(view.client?.addressLines).toEqual(["Manchester"]);
  });
});
