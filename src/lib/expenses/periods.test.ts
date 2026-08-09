import { describe, expect, it } from "vitest";

import {
  addMonths,
  coerceIsoDate,
  describePeriod,
  endOfMonth,
  formatIsoDate,
  isIsoDate,
  parsePeriodKey,
  resolvePeriod,
  startOfMonth,
  todayIso,
} from "./periods";

describe("isIsoDate", () => {
  it("accepts real calendar dates", () => {
    expect(isIsoDate("2026-08-09")).toBe(true);
    expect(isIsoDate("2024-02-29")).toBe(true);
  });

  it("rejects dates that only look real", () => {
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2025-02-29")).toBe(false);
    expect(isIsoDate("2026-13-01")).toBe(false);
    expect(isIsoDate("09/08/2026")).toBe(false);
    expect(isIsoDate("2026-8-9")).toBe(false);
    expect(isIsoDate(undefined)).toBe(false);
  });
});

describe("month arithmetic", () => {
  it("finds the ends of months, including February in a leap year", () => {
    expect(endOfMonth("2026-08-09")).toBe("2026-08-31");
    expect(endOfMonth("2026-02-01")).toBe("2026-02-28");
    expect(endOfMonth("2024-02-15")).toBe("2024-02-29");
    expect(startOfMonth("2026-08-09")).toBe("2026-08-01");
  });

  it("clamps rather than overflowing when the target month is shorter", () => {
    expect(addMonths("2026-03-31", -1)).toBe("2026-02-28");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
  });

  it("crosses year boundaries in both directions", () => {
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
  });
});

describe("resolvePeriod", () => {
  const today = "2026-08-09";

  it("resolves the calendar presets", () => {
    expect(resolvePeriod("this_month", { today })).toMatchObject({
      from: "2026-08-01",
      to: "2026-08-31",
    });
    expect(resolvePeriod("last_month", { today })).toMatchObject({
      from: "2026-07-01",
      to: "2026-07-31",
    });
    expect(resolvePeriod("this_quarter", { today })).toMatchObject({
      from: "2026-07-01",
      to: "2026-09-30",
    });
    expect(resolvePeriod("last_quarter", { today })).toMatchObject({
      from: "2026-04-01",
      to: "2026-06-30",
    });
    expect(resolvePeriod("this_year", { today })).toMatchObject({
      from: "2026-01-01",
      to: "2026-12-31",
    });
    expect(resolvePeriod("last_year", { today })).toMatchObject({
      from: "2025-01-01",
      to: "2025-12-31",
    });
  });

  it("rolls the quarter back across the year boundary in January", () => {
    expect(resolvePeriod("last_quarter", { today: "2026-01-15" })).toMatchObject({
      from: "2025-10-01",
      to: "2025-12-31",
    });
  });

  it("covers twelve whole months, ending with the current one", () => {
    expect(resolvePeriod("last_12_months", { today })).toMatchObject({
      from: "2025-09-01",
      to: "2026-08-31",
    });
  });

  it("leaves 'all time' unbounded", () => {
    expect(resolvePeriod("all", { today })).toMatchObject({ from: null, to: null });
  });

  it("takes custom bounds as given, and swaps a reversed pair", () => {
    expect(resolvePeriod("custom", { from: "2026-01-05", to: "2026-03-05", today })).toMatchObject({
      from: "2026-01-05",
      to: "2026-03-05",
    });
    expect(resolvePeriod("custom", { from: "2026-03-05", to: "2026-01-05", today })).toMatchObject({
      from: "2026-01-05",
      to: "2026-03-05",
    });
  });

  it("drops junk custom bounds instead of querying with them", () => {
    expect(resolvePeriod("custom", { from: "not-a-date", to: "2026-01-05", today })).toMatchObject({
      from: null,
      to: "2026-01-05",
    });
  });

  it("falls back to the default period for an unknown key", () => {
    expect(parsePeriodKey("nonsense")).toBe("this_year");
    expect(parsePeriodKey(undefined)).toBe("this_year");
    expect(parsePeriodKey("last_month")).toBe("last_month");
  });
});

describe("presentation", () => {
  it("describes bounded, half-bounded and unbounded ranges", () => {
    expect(describePeriod(resolvePeriod("all"))).toBe("All time");
    expect(describePeriod({ key: "custom", label: "Custom", from: "2026-01-05", to: null })).toBe(
      "From 5 Jan 2026",
    );
    expect(describePeriod({ key: "custom", label: "Custom", from: null, to: "2026-01-05" })).toBe(
      "Up to 5 Jan 2026",
    );
    expect(describePeriod(resolvePeriod("this_month", { today: "2026-08-09" }))).toBe(
      "1 Aug 2026 – 31 Aug 2026",
    );
  });

  it("formats a calendar date without shifting it by timezone", () => {
    expect(formatIsoDate("2026-01-01")).toBe("1 Jan 2026");
    expect(formatIsoDate("2026-12-31")).toBe("31 Dec 2026");
  });
});

describe("helpers", () => {
  it("normalises optional date input", () => {
    expect(coerceIsoDate(" 2026-08-09 ")).toBe("2026-08-09");
    expect(coerceIsoDate("")).toBeNull();
    expect(coerceIsoDate(null)).toBeNull();
  });

  it("reads today as a UTC calendar date", () => {
    expect(todayIso(new Date("2026-08-09T23:30:00Z"))).toBe("2026-08-09");
  });
});
