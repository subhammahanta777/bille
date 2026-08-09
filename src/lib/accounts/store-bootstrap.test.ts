import { describe, expect, it, vi } from "vitest";

let failNext = true;
const calls: string[] = [];

vi.mock("@/db/client", () => {
  const execute = vi.fn(async () => {
    calls.push("execute");
    if (failNext) {
      failNext = false;
      throw new Error("ECONNREFUSED: transient");
    }
    return [] as unknown[];
  });
  return { db: { execute } };
});

describe("ensureAccountTokensTable memoization", () => {
  it("recovers after a transient failure", async () => {
    const { consumeAccountToken } = await import("./store");

    await expect(consumeAccountToken("id-1")).rejects.toThrow("ECONNREFUSED");
    expect(calls.length).toBe(1);
    await expect(consumeAccountToken("id-2")).resolves.toBe(false);
    expect(calls.length).toBeGreaterThan(1);
  });
});
