import { describe, expect, it } from "vitest";

import { defaultsForCountry } from "./country-defaults";

/**
 * The reported defect: entering "United Kingdom" as the business country and
 * continuing to the money step still offered USD and `en-US`.
 */
describe("defaultsForCountry", () => {
  it("suggests GBP and en-GB for the United Kingdom — the reported case", () => {
    expect(defaultsForCountry("United Kingdom")).toEqual({ currency: "GBP", locale: "en-GB" });
  });

  it("matches the ways people actually type a country", () => {
    for (const written of ["united kingdom", "  United Kingdom  ", "U.K.", "the UK", "GB", "England"]) {
      expect(defaultsForCountry(written), written).toEqual({ currency: "GBP", locale: "en-GB" });
    }
  });

  it("covers the other currencies the money step offers", () => {
    expect(defaultsForCountry("India")?.currency).toBe("INR");
    expect(defaultsForCountry("Canada")?.currency).toBe("CAD");
    expect(defaultsForCountry("Japan")?.currency).toBe("JPY");
    expect(defaultsForCountry("Germany")).toEqual({ currency: "EUR", locale: "de-DE" });
  });

  it("returns null rather than guessing", () => {
    // A wrong suggestion presented as a default is harder to spot than an
    // obviously generic one, so an unknown country must change nothing.
    expect(defaultsForCountry("Wakanda")).toBeNull();
    expect(defaultsForCountry("")).toBeNull();
    expect(defaultsForCountry(null)).toBeNull();
    expect(defaultsForCountry(undefined)).toBeNull();
  });

  it("suggests only currencies the money step can actually select", () => {
    // Suggesting a currency absent from the dropdown would leave the field
    // showing something the user cannot re-pick if they change it.
    const OFFERED = ["USD", "EUR", "GBP", "CAD", "AUD", "NZD", "CHF", "JPY", "INR", "ZAR"];
    for (const name of ["United Kingdom", "India", "Japan", "Germany", "Canada", "Australia", "New Zealand", "Switzerland", "South Africa", "United States"]) {
      expect(OFFERED, name).toContain(defaultsForCountry(name)!.currency);
    }
  });
});
