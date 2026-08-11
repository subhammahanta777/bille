import { describe, expect, it } from "vitest";

import { shortestTurn } from "./interactive-world";

describe("shortestTurn", () => {
  it("crosses the rotation seam by the short route", () => {
    const almostFullTurn = Math.PI * 2 - 0.1;
    expect(shortestTurn(almostFullTurn, 0.1, 1)).toBeCloseTo(0.2);
    expect(shortestTurn(0.1, almostFullTurn, 1)).toBeCloseTo(-0.2);
  });
});
