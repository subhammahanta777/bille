import { describe, expect, it } from "vitest";

import { API_TOKEN_PREFIX, generateApiToken, hashApiToken, looksLikeApiToken, tokenSuffix } from "./tokens";

describe("API token minting", () => {
  it("mints tokens with the recognisable prefix and never repeats one", () => {
    const a = generateApiToken();
    const b = generateApiToken();
    expect(a).not.toBe(b);
    expect(a.startsWith(API_TOKEN_PREFIX)).toBe(true);
  });

  it("hashes deterministically, so a lookup by hash actually works", () => {
    const token = generateApiToken();
    expect(hashApiToken(token)).toBe(hashApiToken(token));
    expect(hashApiToken(token)).not.toBe(token);
  });

  it("only recognises well-formed tokens", () => {
    expect(looksLikeApiToken(generateApiToken())).toBe(true);
    expect(looksLikeApiToken("not-a-token")).toBe(false);
    expect(looksLikeApiToken(undefined)).toBe(false);
    expect(looksLikeApiToken("")).toBe(false);
  });

  it("suffix is the last 4 characters, for telling tokens apart in a list", () => {
    const token = generateApiToken();
    expect(tokenSuffix(token)).toBe(token.slice(-4));
    expect(tokenSuffix(token)).toHaveLength(4);
  });
});
