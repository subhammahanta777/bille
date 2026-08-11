import { describe, expect, it } from "vitest";

import { parseGuestDraft } from "./draft";

/**
 * The draft is parsed straight out of `localStorage`, so a v1 draft written
 * before the layout picker existed must still load — `layoutTemplateKey`
 * carries a `.default` for exactly that. An out-of-range value is still
 * refused, since a bad enum would reach the renderer as a `style` decision.
 */
const legacyDraft = {
  claimId: "3f1a6c5e-7b2d-4c8f-9a41-0d5e6f7a8b90",
  savedAt: 1_754_800_000_000,
  business: { name: "Rowe Studio" },
  client: { companyName: "Acme Retail Ltd" },
  currency: "GBP",
  issueDate: "2026-08-10",
  themeKey: "ink",
  lines: [{ description: "Workshop", quantity: "1", unitPrice: "100", taxRatePercent: "20" }],
};

describe("guestDraftSchema layoutTemplateKey", () => {
  it("defaults a legacy draft without the field to classic", () => {
    const parsed = parseGuestDraft(legacyDraft);
    expect(parsed).not.toBeNull();
    expect(parsed?.layoutTemplateKey).toBe("classic");
  });

  it("keeps a valid choice and rejects an invalid one", () => {
    expect(parseGuestDraft({ ...legacyDraft, layoutTemplateKey: "modern" })?.layoutTemplateKey).toBe(
      "modern",
    );
    expect(parseGuestDraft({ ...legacyDraft, layoutTemplateKey: "fancy" })).toBeNull();
  });
});
