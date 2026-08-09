import { afterEach, describe, expect, it, vi } from "vitest";

import { signPublicLinkToken, verifyPublicLinkToken } from "./token";

const DOC_A = "11111111-1111-4111-8111-111111111111";
const DOC_B = "22222222-2222-4222-8222-222222222222";

/**
 * This is the whole security boundary for `/pay/[token]`: every public route
 * calls `verifyPublicLinkToken` before it queries a document, and queries only
 * the id the verified token names. Proving forgery and cross-document reuse
 * are impossible here is equivalent to proving them impossible at the route.
 */
describe("verifyPublicLinkToken", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("round-trips the document id a token was signed for", () => {
    const token = signPublicLinkToken(DOC_A);
    expect(verifyPublicLinkToken(token)).toEqual({ documentId: DOC_A, expiresAt: null });
  });

  it("a token minted for one document never verifies as another", () => {
    const tokenA = signPublicLinkToken(DOC_A);
    const tokenB = signPublicLinkToken(DOC_B);

    expect(verifyPublicLinkToken(tokenA)?.documentId).toBe(DOC_A);
    expect(verifyPublicLinkToken(tokenB)?.documentId).toBe(DOC_B);
    expect(verifyPublicLinkToken(tokenA)?.documentId).not.toBe(DOC_B);
  });

  it("rejects a token with the document id swapped for another", () => {
    const token = signPublicLinkToken(DOC_A);
    const [, exp, signature] = token.split(".");
    const forged = `${DOC_B}.${exp}.${signature}`;

    expect(verifyPublicLinkToken(forged)).toBeNull();
  });

  it("rejects a tampered signature", () => {
    const token = signPublicLinkToken(DOC_A);
    const lastChar = token.at(-1);
    const tampered = token.slice(0, -1) + (lastChar === "A" ? "B" : "A");

    expect(verifyPublicLinkToken(tampered)).toBeNull();
  });

  it("rejects a tampered expiry (cannot extend a token's life by editing it)", () => {
    const token = signPublicLinkToken(DOC_A, 7);
    const [documentId, exp, signature] = token.split(".");
    const extended = `${documentId}.${Number(exp) + 1_000_000}.${signature}`;

    expect(verifyPublicLinkToken(extended)).toBeNull();
  });

  it("rejects absent, empty and malformed tokens without distinguishing why", () => {
    expect(verifyPublicLinkToken(undefined)).toBeNull();
    expect(verifyPublicLinkToken(null)).toBeNull();
    expect(verifyPublicLinkToken("")).toBeNull();
    expect(verifyPublicLinkToken("not-a-token")).toBeNull();
    expect(verifyPublicLinkToken("../../../etc/passwd")).toBeNull();
    expect(verifyPublicLinkToken(`${DOC_A}.0.tooshort`)).toBeNull();
    expect(verifyPublicLinkToken(`${DOC_A}.notanumber.${"a".repeat(43)}`)).toBeNull();
  });

  it("rejects an expired token", () => {
    const token = signPublicLinkToken(DOC_A, 7);

    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 8 * 24 * 60 * 60 * 1000);

    expect(verifyPublicLinkToken(token)).toBeNull();
  });

  it("a never-expiring token stays valid far in the future", () => {
    const token = signPublicLinkToken(DOC_A, null);

    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 5 * 365 * 24 * 60 * 60 * 1000);

    expect(verifyPublicLinkToken(token)?.documentId).toBe(DOC_A);
  });

  it("throws when asked to sign something that is not a document id", () => {
    expect(() => signPublicLinkToken("drop table documents;")).toThrow();
  });
});
