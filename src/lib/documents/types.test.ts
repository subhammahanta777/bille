import { describe, expect, it } from "vitest";

import {
  DOCUMENT_TYPES,
  addDaysIso,
  daysBetween,
  formatDate,
  isDocumentType,
  isOpen,
  parseDocumentFilter,
  statusPillFor,
} from "./types";

describe("document type vocabulary", () => {
  it("recognises every schema document type and nothing else", () => {
    for (const type of DOCUMENT_TYPES) {
      expect(isDocumentType(type)).toBe(true);
    }
    expect(isDocumentType("receipt")).toBe(false);
    expect(isDocumentType(undefined)).toBe(false);
  });

  it("maps the three extra statuses onto a pill the design system can draw", () => {
    // The schema carries eight statuses; StatusPill knows five. Anything that
    // fell through would render as an untyped pill.
    expect(statusPillFor("accepted")).toBe("paid");
    expect(statusPillFor("declined")).toBe("draft");
    expect(statusPillFor("cancelled")).toBe("draft");
    expect(statusPillFor("overdue")).toBe("overdue");
    expect(statusPillFor("sent")).toBe("sent");
  });

  it("treats sent, unpaid and overdue as money still owed", () => {
    expect(isOpen("sent")).toBe(true);
    expect(isOpen("unpaid")).toBe(true);
    expect(isOpen("overdue")).toBe(true);
    expect(isOpen("paid")).toBe(false);
    expect(isOpen("draft")).toBe(false);
  });

  it("falls back to the all filter for anything unrecognised", () => {
    expect(parseDocumentFilter("overdue")).toBe("overdue");
    expect(parseDocumentFilter("nonsense")).toBe("all");
    expect(parseDocumentFilter(undefined)).toBe("all");
  });
});

describe("calendar date helpers", () => {
  it("adds days without drifting across a month or year boundary", () => {
    expect(addDaysIso("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDaysIso("2026-12-25", 14)).toBe("2027-01-08");
    expect(addDaysIso("2024-02-28", 1)).toBe("2024-02-29");
  });

  it("counts whole days in both directions", () => {
    expect(daysBetween("2026-04-01", "2026-04-15")).toBe(14);
    expect(daysBetween("2026-04-15", "2026-04-01")).toBe(-14);
  });

  it("renders a business date as the day it says, not the day before", () => {
    // The failure this guards: `new Date("2026-04-14")` is UTC midnight, which
    // formats as 13 April anywhere west of Greenwich.
    expect(formatDate("2026-04-14")).toBe("14 Apr 2026");
    expect(formatDate(null)).toBe("—");
  });
});
