import { describe, expect, it } from "vitest";

import {
  generateAccountToken,
  hashAccountToken,
  looksLikeAccountToken,
  RESEND_COOLDOWN_MS,
  RESET_TTL_MS,
  VERIFY_TTL_MS,
  INVITE_TTL_MS,
} from "./tokens";

describe("generateAccountToken", () => {
  it("produces a 43-character base64url string (32 bytes of entropy)", () => {
    const token = generateAccountToken();
    expect(token).toHaveLength(43);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("never repeats across calls", () => {
    const seen = new Set(Array.from({ length: 200 }, () => generateAccountToken()));
    expect(seen.size).toBe(200);
  });
});

describe("hashAccountToken", () => {
  it("is deterministic", () => {
    const token = generateAccountToken();
    expect(hashAccountToken(token)).toBe(hashAccountToken(token));
  });

  it("differs for different tokens", () => {
    expect(hashAccountToken("a")).not.toBe(hashAccountToken("b"));
  });

  it("is a 64-character hex string (SHA-256)", () => {
    expect(hashAccountToken("anything")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("never reproduces the input — the hash is not reversible in miniature", () => {
    const token = generateAccountToken();
    expect(hashAccountToken(token)).not.toBe(token);
  });
});

describe("looksLikeAccountToken", () => {
  it("accepts a real token", () => {
    expect(looksLikeAccountToken(generateAccountToken())).toBe(true);
  });

  it("rejects the wrong length, wrong characters, and non-strings", () => {
    expect(looksLikeAccountToken("too-short")).toBe(false);
    expect(looksLikeAccountToken("!".repeat(43))).toBe(false);
    expect(looksLikeAccountToken(undefined)).toBe(false);
    expect(looksLikeAccountToken(null)).toBe(false);
  });
});

describe("TTL constants", () => {
  it("order shortest-to-longest the way each flow's risk profile expects", () => {
    // A password reset is the highest-stakes link and lives the shortest;
    // a team invitation is the lowest-stakes and lives the longest.
    expect(RESET_TTL_MS).toBeLessThan(VERIFY_TTL_MS);
    expect(VERIFY_TTL_MS).toBeLessThan(INVITE_TTL_MS);
  });

  it("the resend cooldown is shorter than every TTL", () => {
    expect(RESEND_COOLDOWN_MS).toBeLessThan(RESET_TTL_MS);
  });
});
