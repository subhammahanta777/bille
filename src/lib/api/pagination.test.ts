import { describe, expect, it } from "vitest";

import { DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT, paginate, parsePageParams } from "./pagination";

describe("pagination parsing", () => {
  it("defaults limit and offset when absent or junk", () => {
    expect(parsePageParams(new URLSearchParams())).toEqual({ limit: DEFAULT_PAGE_LIMIT, offset: 0 });
    expect(parsePageParams(new URLSearchParams("limit=abc&offset=-5"))).toEqual({
      limit: DEFAULT_PAGE_LIMIT,
      offset: 0,
    });
  });

  it("caps limit at the maximum so a caller cannot request the whole table", () => {
    expect(parsePageParams(new URLSearchParams(`limit=${MAX_PAGE_LIMIT + 500}`)).limit).toBe(
      MAX_PAGE_LIMIT,
    );
  });

  it("respects a valid limit and offset", () => {
    expect(parsePageParams(new URLSearchParams("limit=10&offset=20"))).toEqual({
      limit: 10,
      offset: 20,
    });
  });
});

describe("paginate", () => {
  it("reports hasMore only when there is more past this page", () => {
    const page = paginate([1, 2, 3], { limit: 3, offset: 0 }, 10);
    expect(page.pagination).toEqual({ limit: 3, offset: 0, total: 10, hasMore: true });

    const last = paginate([1, 2], { limit: 3, offset: 8 }, 10);
    expect(last.pagination.hasMore).toBe(false);
  });
});
