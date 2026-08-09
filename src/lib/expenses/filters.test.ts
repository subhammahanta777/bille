import { describe, expect, it } from "vitest";

import { UNCATEGORISED_FILTER_VALUE } from "./constants";
import {
  categorySelectValue,
  expenseFiltersToQuery,
  hasActiveFilters,
  parseExpenseFilters,
} from "./filters";

const TODAY = "2026-08-09";

describe("parseExpenseFilters", () => {
  it("defaults to the current year and the first page", () => {
    const filters = parseExpenseFilters({}, TODAY);

    expect(filters.periodKey).toBe("this_year");
    expect(filters.period.from).toBe("2026-01-01");
    expect(filters.period.to).toBe("2026-12-31");
    expect(filters.category).toBeNull();
    expect(filters.uncategorised).toBe(false);
    expect(filters.query).toBeNull();
    expect(filters.page).toBe(1);
    expect(hasActiveFilters(filters)).toBe(false);
  });

  it("reads a custom range", () => {
    const filters = parseExpenseFilters(
      { period: "custom", from: "2026-04-06", to: "2026-07-05" },
      TODAY,
    );

    expect(filters.period).toMatchObject({ from: "2026-04-06", to: "2026-07-05" });
    expect(hasActiveFilters(filters)).toBe(true);
  });

  it("separates 'no category' from 'a category called nothing'", () => {
    const uncategorised = parseExpenseFilters({ category: UNCATEGORISED_FILTER_VALUE }, TODAY);
    expect(uncategorised.uncategorised).toBe(true);
    expect(uncategorised.category).toBeNull();
    expect(categorySelectValue(uncategorised)).toBe(UNCATEGORISED_FILTER_VALUE);

    const travel = parseExpenseFilters({ category: "Travel" }, TODAY);
    expect(travel.uncategorised).toBe(false);
    expect(travel.category).toBe("Travel");
    expect(categorySelectValue(travel)).toBe("Travel");
  });

  it("takes the first value when a parameter repeats", () => {
    expect(parseExpenseFilters({ period: ["last_month", "all"] }, TODAY).periodKey).toBe(
      "last_month",
    );
  });

  it("ignores junk instead of failing", () => {
    const filters = parseExpenseFilters(
      { period: "yesterday", page: "-4", from: "31/12/2026", q: "   " },
      TODAY,
    );

    expect(filters.periodKey).toBe("this_year");
    expect(filters.page).toBe(1);
    expect(filters.customFrom).toBeNull();
    expect(filters.query).toBeNull();
  });

  it("caps the page and trims the search term", () => {
    expect(parseExpenseFilters({ page: "999999999" }, TODAY).page).toBe(10_000);
    expect(parseExpenseFilters({ q: "  hetzner " }, TODAY).query).toBe("hetzner");
    expect(parseExpenseFilters({ q: "x".repeat(400) }, TODAY).query).toHaveLength(120);
  });
});

describe("expenseFiltersToQuery", () => {
  it("drops defaults so a plain link stays plain", () => {
    expect(expenseFiltersToQuery(parseExpenseFilters({}, TODAY))).toBe("");
  });

  it("keeps the filters when paging", () => {
    const filters = parseExpenseFilters({ period: "last_month", category: "Travel" }, TODAY);
    expect(expenseFiltersToQuery(filters, { page: 3 })).toBe(
      "?period=last_month&category=Travel&page=3",
    );
  });

  it("carries custom bounds, and only for a custom period", () => {
    const custom = parseExpenseFilters(
      { period: "custom", from: "2026-04-06", to: "2026-07-05" },
      TODAY,
    );
    expect(expenseFiltersToQuery(custom)).toBe("?period=custom&from=2026-04-06&to=2026-07-05");

    const preset = parseExpenseFilters({ period: "last_month", from: "2026-04-06" }, TODAY);
    expect(expenseFiltersToQuery(preset)).toBe("?period=last_month");
  });

  it("round-trips the uncategorised sentinel", () => {
    const filters = parseExpenseFilters({ category: UNCATEGORISED_FILTER_VALUE }, TODAY);
    const query = expenseFiltersToQuery(filters);
    expect(query).toContain(`category=${UNCATEGORISED_FILTER_VALUE}`);

    const reparsed = parseExpenseFilters(
      Object.fromEntries(new URLSearchParams(query.slice(1))),
      TODAY,
    );
    expect(reparsed.uncategorised).toBe(true);
  });
});
