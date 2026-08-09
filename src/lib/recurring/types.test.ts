import { describe, expect, it } from "vitest";

import { addDays, advance, describeSchedule, hasFinished } from "./types";

describe("advance", () => {
  it("steps weekly schedules by whole weeks", () => {
    expect(advance("2026-04-01", "weekly", 1)).toBe("2026-04-08");
    expect(advance("2026-04-01", "weekly", 3)).toBe("2026-04-22");
  });

  it("steps monthly, quarterly and yearly schedules", () => {
    expect(advance("2026-04-15", "monthly", 1)).toBe("2026-05-15");
    expect(advance("2026-04-15", "monthly", 2)).toBe("2026-06-15");
    expect(advance("2026-04-15", "quarterly", 1)).toBe("2026-07-15");
    expect(advance("2026-04-15", "yearly", 1)).toBe("2027-04-15");
  });

  it("clamps to the last day of a shorter month instead of overflowing", () => {
    // The bug this prevents: `setUTCMonth` on 31 January rolls into 3 March,
    // which would quietly move a monthly schedule two days every February.
    expect(advance("2026-01-31", "monthly", 1)).toBe("2026-02-28");
    expect(advance("2024-01-31", "monthly", 1)).toBe("2024-02-29");
    expect(advance("2026-03-31", "monthly", 1)).toBe("2026-04-30");
  });

  it("treats a count below one as a single step", () => {
    expect(advance("2026-04-01", "monthly", 0)).toBe("2026-05-01");
  });
});

describe("hasFinished", () => {
  it("is finished once the next run passes the end date", () => {
    expect(
      hasFinished({
        endDate: "2026-06-30",
        maxOccurrences: null,
        occurrencesGenerated: 3,
        nextRunDate: "2026-07-01",
      }),
    ).toBe(true);
  });

  it("is finished once every allowed occurrence has been produced", () => {
    expect(
      hasFinished({
        endDate: null,
        maxOccurrences: 12,
        occurrencesGenerated: 12,
        nextRunDate: "2026-07-01",
      }),
    ).toBe(true);
  });

  it("is not finished with no stop conditions", () => {
    expect(
      hasFinished({
        endDate: null,
        maxOccurrences: null,
        occurrencesGenerated: 99,
        nextRunDate: "2026-07-01",
      }),
    ).toBe(false);
  });
});

describe("describeSchedule", () => {
  it("uses the plain interval name for a count of one", () => {
    expect(describeSchedule("monthly", 1)).toBe("Monthly");
  });

  it("spells out a multiple interval", () => {
    expect(describeSchedule("monthly", 2)).toBe("Every 2 months");
    expect(describeSchedule("weekly", 3)).toBe("Every 3 weeks");
  });
});

describe("addDays", () => {
  it("adds the due-date offset without timezone drift", () => {
    expect(addDays("2026-04-30", 14)).toBe("2026-05-14");
  });
});
