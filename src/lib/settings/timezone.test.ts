import { describe, expect, it } from "vitest";

import { TIMEZONE_ALIASES, canonicalTimezone } from "./timezone";

/**
 * The reported defect: onboarding showed "Timezone detected as Asia/Calcutta."
 *
 * The interesting part is that the platform cannot be relied on to fix this.
 * `Intl` does not canonicalize legacy zone names, and on the runtime this was
 * found on it maps `Asia/Kolkata` *to* `Asia/Calcutta` — so asking for the
 * modern name returns the deprecated one. Hence an explicit table, and hence a
 * test that the table's targets are real.
 */
describe("canonicalTimezone", () => {
  it("replaces the reported deprecated zone", () => {
    expect(canonicalTimezone("Asia/Calcutta")).toBe("Asia/Kolkata");
  });

  it("leaves an already-canonical zone alone", () => {
    expect(canonicalTimezone("Asia/Kolkata")).toBe("Asia/Kolkata");
    expect(canonicalTimezone("Europe/London")).toBe("Europe/London");
  });

  it("passes an unknown zone through rather than inventing one", () => {
    // An alias we have not listed is the status quo, not a regression.
    expect(canonicalTimezone("Mars/Olympus_Mons")).toBe("Mars/Olympus_Mons");
    expect(canonicalTimezone("")).toBe("");
  });

  it("maps every alias to a zone this runtime accepts", () => {
    /*
     * Acceptance, not membership of `Intl.supportedValuesOf("timeZone")`.
     * That list is the runtime's *preferred* spelling, and this ICU build
     * prefers the legacy ones — `Asia/Calcutta` is listed and `Asia/Kolkata` is
     * not, which is the very inversion this module exists to undo. Asserting
     * membership would therefore demand we keep writing the deprecated names.
     *
     * What actually has to hold is that the modern name works everywhere it
     * will be used, so the test constructs a formatter with it. A typo throws
     * RangeError and fails here.
     */
    const rejected = Object.entries(TIMEZONE_ALIASES)
      .filter(([, canonical]) => {
        try {
          new Intl.DateTimeFormat("en", { timeZone: canonical }).format(0);
          return false;
        } catch {
          return true;
        }
      })
      .map(([alias, canonical]) => `${alias} -> ${canonical}`);

    expect(rejected, "alias targets this runtime refuses").toEqual([]);
  });

  it("maps aliases onto the same instant, not merely a valid-looking string", () => {
    // A canonical name that silently pointed at a different offset would be a
    // worse bug than the cosmetic one being fixed.
    const at = Date.UTC(2026, 0, 15, 12, 0, 0);
    const format = (tz: string) =>
      new Intl.DateTimeFormat("en-GB", { timeZone: tz, dateStyle: "short", timeStyle: "short" }).format(at);

    for (const [alias, canonical] of Object.entries(TIMEZONE_ALIASES)) {
      expect(format(canonical), `${alias} and ${canonical} disagree`).toBe(format(alias));
    }
  });

  it("never maps an alias onto another alias", () => {
    // Otherwise one pass through canonicalTimezone would not be enough.
    const chained = Object.entries(TIMEZONE_ALIASES).filter(
      ([, canonical]) => canonical in TIMEZONE_ALIASES,
    );
    expect(chained).toEqual([]);
  });
});
